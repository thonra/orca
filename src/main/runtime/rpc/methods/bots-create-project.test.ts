import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { BotController } from '../../../bots/bot-controller'
import { localBotHomeFilesystem } from '../../../bots/bot-home'
import { Store } from '../../../persistence/loading-store/store'
import {
  closeTestStores,
  createSqliteTestStore
} from '../../../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../../orca-runtime'
import { DESKTOP_RPC_CALLER } from '../callers/rpc-caller-identity'
import { RpcDispatcher } from '../dispatcher'
import { BOT_CREATE_METHOD } from './bots-create'

vi.mock('../../../bots/bot-chat-session', () => ({
  runtimeBotChats: () => ({ sendToChat: async () => ({ outcome: { kind: 'sent' } }) })
}))

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-bot-project-'))
  installFakeAppEnvironment({ getPath: () => root })
})
afterEach(async () => {
  await closeTestStores()
  rmSync(root, { recursive: true, force: true })
})

const openStore = (): Store =>
  createSqliteTestStore(Store, { dataFile: join(root, 'orca-data.json') })

it.each([
  ['by hand', {}],
  [
    'with Smart',
    {
      seed: { purpose: 'Watches releases.' },
      smart: { requestId: '5a3c1e52-7a38-4b7c-9a53-0f5f0a3c9d11' }
    }
  ]
])('binds a bot made %s to its project, still bound after a restart', async (_how, how) => {
  const store = openStore()
  const runtime = new OrcaRuntimeService(store)
  Object.assign(runtime, {
    bots: new BotController({
      getStore: () => store,
      notifyBotsWritten: () => {},
      createFolderWorkspace: async (input) => store.createFolderWorkspace(input),
      deleteFolderWorkspace: async (id) => store.removeFolderWorkspace(id),
      deleteBotAutomations: async () => {},
      botsRoot: () => join(root, 'Bots'),
      slackIconsRoot: () => join(root, 'bot-slack-icons'),
      filesystem: localBotHomeFilesystem
    })
  })
  const mcpServersChanged = vi.spyOn(runtime, 'notifyMcpServersChanged')

  const response = await new RpcDispatcher({ runtime, methods: [BOT_CREATE_METHOD] }).dispatch(
    {
      id: 'create',
      authToken: 'fixture',
      method: 'bots.create',
      params: { name: 'Pebble', agent: 'codex', projectId: 'shop-web', ...how }
    },
    { caller: DESKTOP_RPC_CALLER }
  )

  expect(response).toMatchObject({ ok: true, result: { bot: { projectId: 'shop-web' } } })
  // The project brings its MCP servers to the bot, so open lists read them again.
  expect(mcpServersChanged).toHaveBeenCalledOnce()
  await store.flushPendingOrThrowAsync()
  await closeTestStores()
  expect(openStore().getBots()).toMatchObject([{ name: 'Pebble', projectId: 'shop-web' }])
})
