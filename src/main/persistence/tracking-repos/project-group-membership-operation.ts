import type { Repo } from '../../../shared/repository/repo-types'
import type { RepoHostTarget } from '../../../shared/repository/repo-host-identity'
import type { ProjectGroupMembershipMutation } from '../../../shared/project/groups/project-group-types'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import { findRepoRowForHostScopedWrite } from './repo-update-operations'
import { applyProjectGroupMembership } from './project-group-membership-write'
import type { ProjectGroupMutationOperations } from './project-group-operations'

export function updateStoredProjectGroupMembership(
  operations: ProjectGroupMutationOperations,
  target: RepoHostTarget,
  mutation: ProjectGroupMembershipMutation
): Repo | null {
  const repo = findRepoRowForHostScopedWrite(
    operations.state.repos,
    target.id,
    getRepoExecutionHostId(target)
  )
  if (
    !repo ||
    (mutation.groupId !== null &&
      mutation.kind !== 'remove' &&
      !(operations.state.projectGroups ?? []).some((group) => group.id === mutation.groupId))
  ) {
    return null
  }
  const updated = applyProjectGroupMembership(repo, operations.state.repos, mutation)
  if (!updated) {
    return null
  }
  if (updated !== repo) {
    Object.assign(repo, updated)
    operations.scheduleSave(['repos'])
  }
  return operations.hydrateRepo(repo)
}
