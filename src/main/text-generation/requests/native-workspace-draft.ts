import { randomUUID } from 'node:crypto'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../shared/agent-launch/permissions/agent-chat-permission-mode-option-id'
import { createStructuredAgentSessionOperationId } from '../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { agentSessionSendBodyFingerprint } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { structuredModelEfforts } from '../../../shared/agent-session/options/model-catalog/structured-agent-session-discovered-model'
import { SendBody } from '../../../shared/rpc-contract/structured-agent-session/structured-agent-session-message-params'
import {
  draftWorkspaceSelector,
  type DraftNativeSession,
  type DraftWorkspace
} from '../../../shared/text-generation/draft-generation'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { createBackgroundStructuredAgentSession } from '../../runtime/rpc/methods/structured-agent-session-create-background'
import { registerSmartWorkspaceSession } from '../../runtime/agent-session/launch/smart-workspace-session'
import { closeStructuredAgentSessionChild } from '../../runtime/agent-session/lifecycle/structured-agent-session-close'
import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { watchBotTurnEnds } from '../../bots/bot-run-turn-watch'
import { isBotsProjectGroup } from '../../bots/bot-home'
import type { DraftWorkspaceRun } from './draft-generation'

async function nativeDraftWorkspacePath(
  runtime: OrcaRuntimeService,
  workspace: DraftWorkspace,
  selector: string
): Promise<string | null> {
  if (workspace.kind === 'folder') {
    const store = runtime.requireStore()
    const folder = store.getFolderWorkspaces?.().find(({ id }) => id === workspace.instanceId)
    const group = store.getProjectGroups?.().find(({ id }) => id === folder?.projectGroupId)
    if (!folder || folder.isArchived || !group || isBotsProjectGroup(group)) {
      return null
    }
  }
  return runtime.resolveStructuredAgentSessionLocalWorkspacePath(selector).catch(() => null)
}

export function nativeWorkspaceDraft(
  runtime: OrcaRuntimeService,
  onSession: (session: DraftNativeSession) => void
): DraftWorkspaceRun {
  return async (request, prompt, signal) => {
    const { agent, model, effort, workspace } = request
    if (agent !== 'codex' || !workspace) {
      return { status: 'workspace-unavailable' }
    }
    const worktree = draftWorkspaceSelector(workspace)
    const cwd = await nativeDraftWorkspacePath(runtime, workspace, worktree)
    if (!cwd) {
      return { status: 'workspace-unavailable' }
    }
    signal.throwIfAborted()
    const support = await runtime.getStructuredAgentSessionCreateSupport(worktree, agent, {
      requireInstalledChatProgram: true
    })
    if (!support.supported) {
      return { status: 'workspace-unavailable' }
    }
    if (effort) {
      const catalog = await runtime.structuredAgentModelCatalog()
      const listing = await catalog?.read({ agent, workspacePath: cwd, waitForListing: true })
      const selected =
        !listing || listing.origin === 'unknown'
          ? undefined
          : listing.models.find(({ id }) => id === model)
      if (!selected || !structuredModelEfforts(selected).some(({ value }) => value === effort)) {
        return { status: 'effort-unavailable' }
      }
    }
    await runtime.ensureStructuredAgentSessionHost()
    const host = getStructuredAgentSessionHost()
    if (!host) {
      return { status: 'workspace-unavailable' }
    }
    signal.throwIfAborted()
    const sessionId = randomUUID()
    const clientMessageId = createStructuredAgentSessionOperationId(randomUUID)
    const body = SendBody.parse({
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: prompt }]
    })
    const watch = watchBotTurnEnds(host)
    const releaseWorkspaceSession = registerSmartWorkspaceSession(sessionId)
    try {
      const created = await createBackgroundStructuredAgentSession({
        runtime,
        ensureHost: async () => host,
        caller: { callerKey: 'desktop:smart-draft' },
        envelope: {
          sessionId,
          clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
          expectedRuntimeFence: null,
          payloadFingerprint: ''
        },
        worktree,
        agent,
        options: {
          [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: workspace.permission,
          ...(model ? { model } : {}),
          ...(effort ? { effort } : {})
        },
        ...(model ? { optionsMode: 'replace-model-selection' } : {}),
        atRest: true,
        activate: false,
        firstMessage: { clientMessageId, body },
        beforeFirstMessage: async () => {
          if ((await nativeDraftWorkspacePath(runtime, workspace, worktree)) !== cwd) {
            throw new Error('Smart workspace changed before sending.')
          }
          signal.throwIfAborted()
        },
        beforeDelivery: () => !signal.aborted,
        signal
      })
      signal.throwIfAborted()
      if (!created.ok) {
        return { status: 'failed' }
      }
      onSession({ sessionId, requestId: request.requestId, permission: workspace.permission })
      const turn = await watch.next(
        {
          sessionId,
          clientMessageId,
          fingerprint: agentSessionSendBodyFingerprint(sessionId, body)
        },
        signal
      )
      if ((await nativeDraftWorkspacePath(runtime, workspace, worktree)) !== cwd) {
        return { status: 'workspace-unavailable' }
      }
      signal.throwIfAborted()
      return 'outcome' in turn && turn.outcome === 'success'
        ? { status: 'ready', output: turn.message }
        : { status: 'failed' }
    } finally {
      watch.dispose()
      if (!host.deps.store.getConversation(sessionId)) {
        releaseWorkspaceSession()
      } else {
        const close = await closeStructuredAgentSessionChild(sessionId, {
          evictedBy: 'workspace-draft-finished',
          runtime,
          surface: null
        })
        if (close.stopped) {
          releaseWorkspaceSession()
        } else if (close.whenStartEnds) {
          void close.whenStartEnds.then((stopped) => {
            if (stopped) {
              releaseWorkspaceSession()
            }
          })
        }
      }
    }
  }
}
