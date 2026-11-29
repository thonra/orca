import type { ProjectGroupMembershipMutation } from '../../../shared/project/groups/project-group-types'
import { assertWslMoveRepoWritable } from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import type { RuntimeProjectGroupDependencies } from './runtime-project-group-contract'

export function createRuntimeMembershipUpdate(getDeps: () => RuntimeProjectGroupDependencies) {
  return async (
    repoSelector: string,
    mutation: ProjectGroupMembershipMutation,
    connectionId?: string | null
  ) => {
    const deps = getDeps()
    const store = deps.getStore()
    if (!store?.updateProjectGroupMembership) {
      throw new Error('runtime_unavailable')
    }
    const repo = await deps.resolveRepo(repoSelector, connectionId)
    assertWslMoveRepoWritable(store, repo)
    const updated = store.updateProjectGroupMembership(repo, mutation)
    if (updated) {
      deps.notifyReposChanged()
    }
    return updated
  }
}
