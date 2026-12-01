import { z } from 'zod'
import type { BrowserWindow } from 'electron'
import { projectGroupDraftRequestSchema } from '../../../shared/project/groups/project-group-draft'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { addFanoutListener } from '../../runtime/events/event-listener-fanout'
import { registerLazyIpcHandleGroup } from '../lazy-ipc-handle-group'
import { isTrustedMainRendererSender } from '../renderer-requests/main-renderer-sender-trust'

export const PROJECT_GROUP_DRAFT_CHANNELS = [
  'projectGroups:generateDraft',
  'projectGroups:cancelDraft'
] as const

export function registerProjectGroupDraftHandlers(
  mainWindow: BrowserWindow,
  store: Store,
  runtime: OrcaRuntimeService
): void {
  registerLazyIpcHandleGroup(PROJECT_GROUP_DRAFT_CHANNELS, async (ipc) => {
    const { generateProjectGroupDraft } =
      await import('../../text-generation/requests/project-group-draft-generation')
    let active: { requestId: string; controller: AbortController } | undefined
    ipc.handle('projectGroups:generateDraft', async (event, raw: unknown) => {
      if (!isTrustedMainRendererSender(event.sender, mainWindow.webContents.id)) {
        return { status: 'unavailable' }
      }
      const request = projectGroupDraftRequestSchema.parse(raw)
      active?.controller.abort()
      const controller = new AbortController()
      active = { requestId: request.requestId, controller }
      const release = addFanoutListener(event.sender, 'destroyed', () => controller.abort())
      try {
        return await generateProjectGroupDraft(
          request,
          store.getSettings(),
          runtime.getCommitMessageAgentEnvironmentResolvers(),
          controller.signal
        )
      } finally {
        release()
        if (active?.controller === controller) {
          active = undefined
        }
      }
    })
    ipc.handle('projectGroups:cancelDraft', (event, raw: unknown) => {
      if (
        isTrustedMainRendererSender(event.sender, mainWindow.webContents.id) &&
        active?.requestId === z.uuid().parse(raw)
      ) {
        active.controller.abort()
      }
    })
  })
}
