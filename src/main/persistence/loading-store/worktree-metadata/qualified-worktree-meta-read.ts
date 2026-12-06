import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { composeWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'

export function unambiguousLegacyMeta(
  state: PersistedState,
  worktreeId: string,
  hostId: ExecutionHostId
): WorktreeMeta | undefined {
  const row = state.worktreeMeta[worktreeId]
  if (!row || row.hostId) {
    return row?.hostId === hostId ? row : undefined
  }
  const repoId = getRepoIdFromWorktreeId(worktreeId)
  return state.repos.filter((repo) => repo.id === repoId).length <= 1 ? row : undefined
}

export function getUnambiguousWorktreeMetaForHost(
  state: PersistedState,
  worktreeId: string,
  hostId: ExecutionHostId
): WorktreeMeta | undefined {
  const alias = composeWorktreeHostIdentity(hostId, worktreeId)
  const identities = state.worktreeIdentityAliases?.[alias] ?? []
  if (identities.length) {
    const row = identities.length === 1 ? state.worktreeMetaByIdentity?.[identities[0]] : undefined
    return row?.hostId === hostId ? row : undefined
  }
  return unambiguousLegacyMeta(state, worktreeId, hostId)
}
