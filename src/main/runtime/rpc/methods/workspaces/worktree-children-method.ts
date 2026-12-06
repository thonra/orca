import { toSshExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { WorktreeChildrenParams } from '../../../../../shared/rpc-contract/workspaces/worktree-query-params'
import { isFloatingWorkspaceId } from '../../../../../shared/workspace/identity/floating-workspace-worktree'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { defineMethod, InvalidArgumentError } from '../../core'
import { readActingSessionRecord } from '../../orchestration/callers/orchestration-session-caller'

export const WORKTREE_CHILDREN_METHOD = defineMethod({
  name: 'worktree.children',
  permission: 'workspace',
  share: 'not-shared',
  params: WorktreeChildrenParams,
  handler: async (
    { worktree },
    { caller, runtime, orchestrationCompatibilityEvidence: evidence }
  ) => {
    if (worktree !== undefined) {
      return runtime.listWorkspaceChildWorktreesForSelector(worktree)
    }
    if (caller?.kind === 'local-cli' && evidence?.agentSessionId && !evidence.host) {
      const { record } = await readActingSessionRecord(
        runtime,
        evidence.agentSessionId,
        'worktree.children'
      )
      return runtime.listWorkspaceChildWorktrees(record.location)
    }
    if (caller?.kind === 'local-cli' && evidence) {
      const verified = runtime.verifyOrchestrationCompatibilityCaller(evidence, {
        currentRuntimeLaunchSufficient: true
      })
      const terminal =
        verified && runtime.getOrchestrationDispatchAuthority(verified.terminalHandle)
      if (terminal && terminal.processIncarnation === verified?.processIncarnation) {
        const { worktreeId, hostScope } = terminal
        return runtime.listWorkspaceChildWorktrees({
          workspaceId: worktreeId,
          workspaceKind:
            isFloatingWorkspaceId(worktreeId) || parseWorkspaceKey(worktreeId)?.type === 'folder'
              ? 'folder'
              : 'git-worktree',
          executionHostId:
            hostScope.kind === 'ssh' ? toSshExecutionHostId(hostScope.targetId) : hostScope.hostId,
          wslDistro: hostScope.kind === 'wsl' ? hostScope.distro : null
        })
      }
    }
    throw new InvalidArgumentError(
      'Could not identify the calling workspace. Pass --worktree <selector>.'
    )
  }
})
