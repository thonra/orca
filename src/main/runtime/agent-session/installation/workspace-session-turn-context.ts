import type { OpenedAgentSessionRecordStore } from '../records/agent-session-record-store-slot'
import type { StructuredAgentSessionRuntimeDeps } from './structured-agent-session-runtime-contract'
import { withWorkspaceChildWorktreeContext } from './workspace-child-worktree-turn-context'
import { withWorkspaceBrowserTurnContext } from './workspace-browser-turn-context'
import { isSmartWorkspaceSession } from '../launch/smart-workspace-session'
export function workspaceSessionTurnContext(
  deps: StructuredAgentSessionRuntimeDeps,
  store: OpenedAgentSessionRecordStore['store']
) {
  const workspaceContext = deps.listWorkspaceChildWorktrees
    ? withWorkspaceChildWorktreeContext(
        { getRecord: store.getRecord, listChildren: deps.listWorkspaceChildWorktrees },
        deps.turnContext
      )
    : deps.turnContext
  return withWorkspaceBrowserTurnContext(
    (sessionId) =>
      isSmartWorkspaceSession(sessionId) || deps.readOnlySession?.(sessionId)
        ? null
        : store.getRecord(sessionId),
    workspaceContext
  )
}
