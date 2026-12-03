import { ipcMain } from 'electron'
import { z } from 'zod'
import { folderDraftRequestSchema } from '../../shared/folder-workspaces/folder-workspace-smart-draft'
import { botSmartDraftRequestSchema } from '../../shared/bots/bot-smart-draft'
import {
  DRAFT_AGENTS,
  type DraftGenerationRequest
} from '../../shared/text-generation/draft-generation'
import type { BrowserWindow } from 'electron'
import { projectGroupDraftRequestSchema } from '../../shared/project/groups/project-group-draft'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { addFanoutListener } from '../runtime/events/event-listener-fanout'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'
import { isTrustedMainRendererSender } from './renderer-requests/main-renderer-sender-trust'
import type { DraftGenerationContext } from '../text-generation/requests/draft-generation'

type DraftSettings = ReturnType<Store['getSettings']>
type EnvironmentResolvers = ReturnType<
  OrcaRuntimeService['getCommitMessageAgentEnvironmentResolvers']
>

function registerDraft<Request extends DraftGenerationRequest, Result>(
  [generate, cancel]: readonly [string, string],
  schema: { parse: (raw: unknown) => Request },
  load: () => Promise<
    (
      request: Request,
      settings: DraftSettings,
      resolvers: EnvironmentResolvers,
      signal: AbortSignal,
      context?: DraftGenerationContext
    ) => Promise<Result>
  >,
  mainWindow: BrowserWindow,
  store: Store,
  runtime: OrcaRuntimeService
): void {
  ipcMain.removeHandler(generate)
  ipcMain.removeHandler(cancel)
  registerLazyIpcHandleGroup([generate, cancel], async (ipc) => {
    const run = await load()
    let active: { requestId: string; controller: AbortController } | undefined
    ipc.handle(generate, async (event, raw: unknown) => {
      if (!isTrustedMainRendererSender(event.sender, mainWindow.webContents.id)) {
        return { status: 'unavailable' }
      }
      const request = schema.parse(raw)
      active?.controller.abort()
      const controller = new AbortController()
      active = { requestId: request.requestId, controller }
      const release = addFanoutListener(event.sender, 'destroyed', () => controller.abort())
      try {
        return await run(
          request,
          store.getSettings(),
          runtime.getCommitMessageAgentEnvironmentResolvers(),
          controller.signal,
          {
            runWorkspace: async (...args) => {
              const { nativeWorkspaceDraft } =
                await import('../text-generation/requests/native-workspace-draft')
              return nativeWorkspaceDraft(runtime, (session) => {
                if (!event.sender.isDestroyed()) {
                  event.sender.send('smartDraft:nativeSession', session)
                }
              })(...args)
            },
            resolveProjectGroup: async (selection) => {
              const { resolveDraftProjectGroup } =
                await import('../text-generation/requests/draft-project-group-context')
              return resolveDraftProjectGroup(runtime.requireStore(), selection)
            }
          }
        )
      } finally {
        release()
        if (active?.controller === controller) {
          active = undefined
        }
      }
    })
    ipc.handle(cancel, (event, raw: unknown) => {
      if (
        isTrustedMainRendererSender(event.sender, mainWindow.webContents.id) &&
        active?.requestId === z.uuid().parse(raw)
      ) {
        active.controller.abort()
      }
    })
  })
}

export function registerDraftHandlers(
  mainWindow: BrowserWindow,
  store: Store,
  runtime: OrcaRuntimeService
): void {
  const models = 'smartDraft:listModels'
  ipcMain.removeHandler(models)
  registerLazyIpcHandleGroup([models], async (ipc) => {
    const [{ listDraftModels }, { prepareCodexOrClaudeTextGenerationEnv }] = await Promise.all([
      import('../text-generation/requests/draft-model-listing'),
      import('../text-generation/execution/commit-message-agent-environment')
    ])
    ipc.handle(models, async (event, input: unknown) => {
      const agent = z.enum(DRAFT_AGENTS).safeParse(input)
      if (
        !agent.success ||
        !isTrustedMainRendererSender(event.sender, mainWindow.webContents.id) ||
        store.getSettings().disabledTuiAgents?.includes(agent.data)
      ) {
        return null
      }
      const env = await prepareCodexOrClaudeTextGenerationEnv(
        agent.data,
        runtime.getCommitMessageAgentEnvironmentResolvers()
      )
      return env.ok ? listDraftModels(agent.data, env.env) : null
    })
  })
  registerDraft(
    ['projectGroups:generateDraft', 'projectGroups:cancelDraft'],
    projectGroupDraftRequestSchema,
    async () =>
      (await import('../text-generation/requests/project-group-draft-generation'))
        .generateProjectGroupDraft,
    mainWindow,
    store,
    runtime
  )
  registerDraft(
    ['botDraft:generate', 'botDraft:cancel'],
    botSmartDraftRequestSchema,
    async () => (await import('../text-generation/requests/bot-draft-generation')).generateBotDraft,
    mainWindow,
    store,
    runtime
  )
  registerDraft(
    ['folderDraft:generate', 'folderDraft:cancel'],
    folderDraftRequestSchema,
    async () =>
      (await import('../text-generation/requests/folder-draft-generation')).generateFolderDraft,
    mainWindow,
    store,
    runtime
  )
}
