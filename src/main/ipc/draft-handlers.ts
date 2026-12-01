import { ipcMain } from 'electron'
import { z } from 'zod'
import { folderDraftRequestSchema } from '../../shared/folder-workspaces/folder-workspace-smart-draft'
import { botSmartDraftRequestSchema } from '../../shared/bots/bot-smart-draft'
import type { DraftGenerationRequest } from '../../shared/text-generation/draft-generation'
import type { BrowserWindow } from 'electron'
import { projectGroupDraftRequestSchema } from '../../shared/project/groups/project-group-draft'
import type { Store } from '../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { addFanoutListener } from '../runtime/events/event-listener-fanout'
import { registerLazyIpcHandleGroup } from './lazy-ipc-handle-group'
import { isTrustedMainRendererSender } from './renderer-requests/main-renderer-sender-trust'
import type { DraftWorkspaceRun } from '../text-generation/requests/draft-generation'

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
      runWorkspace?: DraftWorkspaceRun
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
          request.workspace
            ? async (...args) => {
                const { nativeWorkspaceDraft } =
                  await import('../text-generation/requests/native-workspace-draft')
                return nativeWorkspaceDraft(runtime, (session) => {
                  if (!event.sender.isDestroyed()) {
                    event.sender.send('smartDraft:nativeSession', session)
                  }
                })(...args)
              }
            : undefined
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
