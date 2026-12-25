import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftGenerationContext } from '../text-generation/requests/draft-generation'

type Listener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
type Run = (
  request: { requestId: string },
  settings: unknown,
  resolvers: unknown,
  signal: AbortSignal,
  context?: DraftGenerationContext
) => Promise<unknown>

const { handlers, run, nativeDraft } = vi.hoisted(() => ({
  handlers: new Map<string, unknown>(),
  run: { bot: vi.fn(), folder: vi.fn(), projectGroup: vi.fn(), models: vi.fn() },
  nativeDraft: vi.fn()
}))

vi.mock('electron', () => ({
  BrowserWindow: { getFocusedWindow: () => null },
  ipcMain: {
    handle: (channel: string, listener: unknown) => handlers.set(channel, listener),
    removeHandler: (channel: string) => handlers.delete(channel)
  }
}))
// The agents that write a draft and list models; everything before them is real.
vi.mock('../text-generation/requests/bot-draft-generation', () => ({ generateBotDraft: run.bot }))
vi.mock('../text-generation/requests/folder-draft-generation', () => ({
  generateFolderDraft: run.folder
}))
vi.mock('../text-generation/requests/project-group-draft-generation', () => ({
  generateProjectGroupDraft: run.projectGroup
}))
vi.mock('../text-generation/requests/draft-model-listing', () => ({ listDraftModels: run.models }))
vi.mock('../text-generation/execution/commit-message-agent-environment', () => ({
  prepareCodexOrClaudeTextGenerationEnv: async () => ({ ok: true, env: {} })
}))
vi.mock('../text-generation/requests/native-workspace-draft', () => ({
  nativeWorkspaceDraft: nativeDraft
}))

import { registerBookmarkIpcHandlers } from '../bookmarks/bookmark-ipc'
import {
  registerAppWindow,
  resetAppWindowRegistryForTests,
  type AppWindowKind
} from '../window/app-window-registry'
import { registerDraftHandlers } from './draft-handlers'

let nextId = 1
class FakeWebContents extends EventEmitter {
  readonly id = nextId++
  readonly send = vi.fn()
  constructor(private readonly type: ReturnType<WebContents['getType']> = 'window') {
    super()
  }
  isDestroyed = (): boolean => false
  isCrashed = (): boolean => false
  getType = (): ReturnType<WebContents['getType']> => this.type
  getURL = (): string => 'file:///orca/index.html'
}

function open(kind: AppWindowKind): FakeWebContents {
  const webContents = new FakeWebContents()
  const window = Object.assign(new EventEmitter(), {
    webContents,
    isDestroyed: () => false,
    isFocused: () => false
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the registry reads only the members given here
  registerAppWindow(window as unknown as BrowserWindow, { kind, restore: 'none' })
  return webContents
}

async function invoke(channel: string, sender: FakeWebContents, ...args: unknown[]) {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: ipcMain.handle above stored this listener
  const listener = handlers.get(channel) as Listener
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only the sender
  return listener({ sender } as unknown as IpcMainInvokeEvent, ...args)
}

const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'
const ask = (requestId: string) => ({
  requestId,
  agent: 'codex',
  source: 'a release bot',
  history: []
})
const DRAFTS = [
  ['botDraft', 'bot', { currentDraft: { name: '', purpose: '' } }],
  ['folderDraft', 'folder', { currentDraft: { name: '', children: [] }, eligibleRepositories: [] }],
  ['projectGroups', 'projectGroup', { currentDraft: { name: '', description: '' } }]
] as const
const channels = (kind: string) =>
  kind === 'projectGroups'
    ? (['projectGroups:generateDraft', 'projectGroups:cancelDraft'] as const)
    : ([`${kind}:generate`, `${kind}:cancel`] as const)

let profile: string
beforeEach(() => {
  vi.stubEnv('ELECTRON_RENDERER_URL', '')
  resetAppWindowRegistryForTests()
  handlers.clear()
  for (const mock of [...Object.values(run), nativeDraft]) {
    mock.mockReset()
  }
  profile = mkdtempSync(join(tmpdir(), 'orca-window-access-'))
  const store = { getProfileStorageDirectory: () => profile, getSettings: () => ({}) }
  const runtime = { getCommitMessageAgentEnvironmentResolvers: () => ({}) }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only the members given here
  registerBookmarkIpcHandlers(() => store as never)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handlers read only the members given here
  registerDraftHandlers(store as never, runtime as never)
})
afterEach(() => {
  rmSync(profile, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

/** Everything that isn't a full Orca window: Orca's small windows, web pages, an unknown window. */
const outsiders = (): [string, FakeWebContents][] => [
  ['dashboard', open('dashboard')],
  ['web page', new FakeWebContents('webview')],
  ['unregistered window', new FakeWebContents()]
]

describe('bookmarks', () => {
  const addFolder = { type: 'saveFolder', name: 'Release notes' }

  it('are read and changed from the main window and from a workspace window', async () => {
    const main = open('main')
    const workspace = open('workspace')
    await invoke('bookmarks:mutate', workspace, addFolder)
    const seen = { folders: [{ name: 'Release notes' }] }
    expect(await invoke('bookmarks:list', main)).toMatchObject(seen)
    expect(await invoke('bookmarks:list', workspace)).toMatchObject(seen)
  })

  it('stay closed to every other window and to web pages', async () => {
    const main = open('main')
    for (const [name, sender] of outsiders()) {
      await expect(invoke('bookmarks:list', sender), name).rejects.toThrow('Orca desktop window')
      await expect(invoke('bookmarks:mutate', sender, addFolder), name).rejects.toThrow(
        'Orca desktop window'
      )
    }
    expect(await invoke('bookmarks:list', main)).toMatchObject({ folders: [] })
  })
})

describe.each(DRAFTS)('Smart drafts of %s', (kind, generator, fields) => {
  const [generate, cancel] = channels(kind)

  it('answer the window that asked, and one window never stops another', async () => {
    const main = open('main')
    const workspace = open('workspace')
    const signals = new Map<string, AbortSignal>()
    const finish = new Map<string, (result: unknown) => void>()
    const start: Run = (request, _settings, _resolvers, signal) => {
      signals.set(request.requestId, signal)
      return new Promise((resolve) => finish.set(request.requestId, resolve))
    }
    run[generator].mockImplementation(start)

    const first = invoke(generate, main, { ...ask(FIRST), ...fields })
    const second = invoke(generate, workspace, { ...ask(SECOND), ...fields })
    await vi.waitFor(() => expect(finish.size).toBe(2))
    expect(signals.get(FIRST)?.aborted).toBe(false)

    await invoke(cancel, main, SECOND)
    expect(signals.get(SECOND)?.aborted).toBe(false)
    await invoke(cancel, workspace, SECOND)
    expect(signals.get(SECOND)?.aborted).toBe(true)
    expect(signals.get(FIRST)?.aborted).toBe(false)

    finish.get(FIRST)?.({ status: 'ready', reply: 'for main' })
    finish.get(SECOND)?.({ status: 'cancelled' })
    expect(await first).toMatchObject({ reply: 'for main' })
    expect(await second).toMatchObject({ status: 'cancelled' })
  })

  it('stay closed to every other window and to web pages', async () => {
    open('main')
    for (const [name, sender] of outsiders()) {
      expect(await invoke(generate, sender, { ...ask(FIRST), ...fields }), name).toEqual({
        status: 'unavailable'
      })
    }
    expect(run[generator]).not.toHaveBeenCalled()
  })
})

it('sends the chat a draft opens only to the window that asked', async () => {
  const main = open('main')
  const workspace = open('workspace')
  const chat = { requestId: FIRST, sessionId: 'chat-1', permission: 'ask' }
  nativeDraft.mockImplementation((_runtime, onSession: (session: unknown) => void) => async () => {
    onSession(chat)
    return { status: 'ready' }
  })
  const start: Run = async (_request, _settings, _resolvers, signal, context) =>
    context?.runWorkspace?.(expect.anything(), '', signal)
  run.bot.mockImplementation(start)
  await invoke('botDraft:generate', workspace, {
    ...ask(FIRST),
    currentDraft: { name: '', purpose: '' }
  })
  expect(workspace.send).toHaveBeenCalledExactlyOnceWith('smartDraft:nativeSession', chat)
  expect(main.send).not.toHaveBeenCalled()
})

it('lists models for a workspace window, never for other windows or web pages', async () => {
  open('main')
  const workspace = open('workspace')
  run.models.mockResolvedValue([{ id: 'model-1' }])
  expect(await invoke('smartDraft:listModels', workspace, 'codex')).toEqual([{ id: 'model-1' }])
  run.models.mockClear()
  for (const [name, sender] of outsiders()) {
    expect(await invoke('smartDraft:listModels', sender, 'codex'), name).toBeNull()
  }
  expect(run.models).not.toHaveBeenCalled()
})
