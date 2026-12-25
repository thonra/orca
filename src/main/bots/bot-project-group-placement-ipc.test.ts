import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow } from 'electron'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('electron', () => ({
  app: { getPath: () => '', on: vi.fn(), removeListener: vi.fn() },
  BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
  ipcMain: {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel),
    on: vi.fn(),
    removeAllListeners: vi.fn()
  },
  safeStorage: { isEncryptionAvailable: () => false },
  screen: { getAllDisplays: () => [] },
  webContents: { fromId: () => null }
}))

import {
  BACKEND_RUNTIME_CONTROL_INVOKE_METHOD,
  BackendRuntimeControlInvokeParamsSchema
} from '../../shared/backend/backend-control-lane'
import { BackendRuntimeCoreIpcInvokeParamsSchema } from '../../shared/backend/backend-runtime-contract'
import { makeTestBot } from '../../shared/bots/bot.test-fixture'
import { getDefaultPersistedState } from '../../shared/orca-profiles/constants'
import { MAIN_WINDOW_KEY } from '../../shared/window-ownership/window-claims'
import { createBackendCoreIpcHost } from '../backend/backend-core-ipc-host'
import { registerBackendDesktopStateIpcHandlers } from '../backend/backend-desktop-state-ipc-registration'
import { createRendererShutdownCheckpointService } from '../core-desktop/renderer-shutdown-checkpoint-service'
import { createBackendCoreIpcForwarder } from '../ipc/runtime-client/backend-core-ipc-forwarding'
import { registerUIHandlers } from '../ipc/ui'
import type { Store } from '../persistence/loading-store/store'
import {
  closeTestStores,
  createStore,
  testState,
  writeDataFile
} from '../persistence/persistence-test-harness'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  registerAppWindow,
  resetAppWindowRegistryForTests,
  type AppWindowKind
} from '../window/app-window-registry'

const TEAM_BOT = { hostId: 'local', id: 'bot-1' }
const GROUP = { hostId: 'local', id: 'group-1' }
const STALE = { assignments: {} }
const disposers: (() => void)[] = []

function openWindow(id: number, kind: AppWindowKind, windowKey: string) {
  const webContents = {
    id,
    isDestroyed: () => false,
    getType: () => 'window',
    getURL: () => 'app://renderer',
    send: vi.fn(),
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    removeListener: vi.fn()
  }
  const window = { id, webContents, isDestroyed: () => false, on: vi.fn(), once: vi.fn() }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The registry only reads webContents and lifecycle hooks.
  registerAppWindow(window as unknown as BrowserWindow, { kind, windowKey, restore: 'window-list' })
  return async (channel: string, ...args: unknown[]) => {
    const handler = handlers.get(channel)
    if (!handler) {
      throw new Error(`No handler registered for '${channel}'`)
    }
    return handler({ sender: webContents }, ...args)
  }
}

function serveFromBackend(store: Store): void {
  const host = createBackendCoreIpcHost()
  const disposeState = registerBackendDesktopStateIpcHandlers({
    registrar: host.registrar,
    userDataPath: testState.dir,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: UI state handlers never read the runtime.
    runtime: {} as OrcaRuntimeService,
    store,
    hasLiveDesktopRenderer: () => false,
    hostSend: () => {}
  })
  const forwarder = createBackendCoreIpcForwarder(
    {
      callRuntimeControl: async (method, params, signal) =>
        host.invoke(
          method === BACKEND_RUNTIME_CONTROL_INVOKE_METHOD
            ? BackendRuntimeControlInvokeParamsSchema.parse(params)
            : BackendRuntimeCoreIpcInvokeParamsSchema.parse(params),
          signal ?? new AbortController().signal
        )
    },
    { trackSender: () => {}, getBackendIncarnation: () => 'inc-1' }
  )
  forwarder.register()
  disposers.push(() => {
    forwarder.dispose()
    disposeState()
    host.dispose()
  })
}

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-bot-placement-'))
  writeDataFile({
    ...getDefaultPersistedState(testState.dir),
    botsPermissionDefaultMigrated: true,
    bots: [
      makeTestBot({
        presetTeam: {
          deploymentId: '00000000-0000-4000-8000-000000000001',
          roleId: 'reviewer',
          tools: 'ask'
        }
      })
    ]
  })
})

afterEach(async () => {
  disposers.splice(0).forEach((dispose) => dispose())
  handlers.clear()
  resetAppWindowRegistryForTests()
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

it.each([
  ['main process', (store: Store) => registerUIHandlers(store)],
  ['backend process', serveFromBackend]
])('keeps a Bot in its chosen sidebar group: %s', async (_name, serve) => {
  const store = createStore()
  serve(store)
  const main = openWindow(1, 'main', MAIN_WINDOW_KEY)
  const second = openWindow(2, 'workspace', 'second')
  const popout = openWindow(3, 'dashboard', 'dashboard')
  const placements = () => store.getUI().botProjectGroups

  await second('ui:setBotProjectGroup', TEAM_BOT, GROUP)
  const placed = { assignments: { 'local\u0000bot-1': GROUP } }
  expect(placements()).toMatchObject(placed)

  await main('ui:set', { botProjectGroups: { ...STALE, filter: 'default' } })
  expect(placements()).toEqual({ ...placed, filter: 'default' })
  await second('ui:set', { botProjectGroups: { ...STALE, filter: GROUP } })
  expect(placements()).toEqual({ ...placed, filter: GROUP })
  const checkpoint = createRendererShutdownCheckpointService(store).stage({
    sessions: [],
    ui: { botProjectGroups: { ...STALE, filter: 'all' } }
  })
  await expect(checkpoint.durable).resolves.toEqual({ ok: true })
  expect(placements()).toEqual({ ...placed, filter: 'all' })

  await expect(popout('ui:setBotProjectGroup', TEAM_BOT, null)).rejects.toThrow()
  expect(createStore().getUI().botProjectGroups).toEqual({ ...placed, filter: 'all' })

  // An unfinished team deployment re-places its Bots unless the owner's choice is on record.
  await main('ui:setBotProjectGroup', TEAM_BOT, null)
  expect(placements()).toEqual({
    filter: 'all',
    assignments: {},
    explicitDefaultAssignments: ['local\u0000bot-1']
  })
})
