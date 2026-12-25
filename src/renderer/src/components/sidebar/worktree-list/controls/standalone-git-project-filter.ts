import type { AppState } from '@/store/types'
import { isSecondaryAppWindow } from '@/lib/workspace/ownership/window-ownership-client'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { worktreePassesSidebarFilters } from '../listing/worktree-filter-visibility'
import { sidebarHasActiveFilters } from './sidebar-filter-actions'

/** The shared filters plus "Hide standalone Git projects", which only the Projects list applies. */
export function projectsListHasActiveFilters(
  ...[state, options]: Parameters<typeof sidebarHasActiveFilters>
): boolean {
  return (
    (!options?.ignoreProjectAndHost && state.hideStandaloneGitProjects === true) ||
    sidebarHasActiveFilters(state, options)
  )
}

/** Turns the filter off when it alone still hides this workspace's row; run after lifting the others. */
export function revealStandaloneGitProject(
  state: Pick<AppState, 'hideStandaloneGitProjects' | 'setHideStandaloneGitProjects'>,
  worktree: Worktree
): void {
  if (!state.hideStandaloneGitProjects || !worktree.isMainWorktree || isSecondaryAppWindow()) {
    return
  }
  const { id, hostId } = worktree
  if (
    worktreePassesSidebarFilters(id, hostId, { ignoreStandaloneGitProjects: true }) &&
    !worktreePassesSidebarFilters(id, hostId)
  ) {
    state.setHideStandaloneGitProjects(false)
  }
}
