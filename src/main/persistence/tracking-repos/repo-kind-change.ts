import type { PersistedState } from '../../../shared/orca-profiles/persisted-state-types'
import type { Repo } from '../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import { findExtraFolderWorkspaceIds } from '../../workspaces/catalog/folder-workspace-meta-presence'

/** Switching to git-only listing must not hide folder workspaces and trigger saved-tab purging. */
export function assertKindChangeKeepsFolderWorkspaces(
  repo: Repo,
  nextKind: Repo['kind'] | undefined,
  worktreeMeta: PersistedState['worktreeMeta']
): void {
  if (nextKind !== 'git' || !isFolderRepo(repo)) {
    return
  }
  const count = findExtraFolderWorkspaceIds(repo, worktreeMeta).length
  if (count > 0) {
    throw new Error(
      `This folder project has ${count} other workspace${count === 1 ? '' : 's'} that a Git project can't show, so its type was not changed. Delete ${count === 1 ? 'that workspace' : 'those workspaces'} first, or keep it as a folder project.`
    )
  }
}
