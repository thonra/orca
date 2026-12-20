import { useAppStore } from '@/store'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { getIndexedRepoMap } from '@/store/repos/repository-catalog-index'
import {
  getSettingsFocusedExecutionHostId,
  getWorktreeExecutionHostId,
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import './visible-worktrees'
import { computeVisibleWorktrees } from './compute-visible-worktrees'
import { buildVisibleWorktreeOptionsFromState } from './visible-worktree-options-from-state'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { computeRenderedSidebarRows } from './rendered-sidebar-worktree-order'
import type { Worktree } from '../../../../../../shared/worktree/types'

const UNCOLLAPSED_GROUPS = new Set<string>()

/** Check filters without collapse/order elision; a known host must match so a visible twin cannot qualify another host. */
export function worktreePassesSidebarFilters(
  worktreeId: string,
  executionHostId?: ExecutionHostId,
  options?: { ignoreStandaloneGitProjects?: boolean }
): boolean {
  const state = useAppStore.getState()
  const repoMap = getIndexedRepoMap(state.repos)
  const requestedHostId = executionHostId ? normalizeExecutionHostId(executionHostId) : null
  const defaultHostId = getSettingsFocusedExecutionHostId(state.settings)
  const statuses = readRuntimeStatuses()
  const worktrees = computeVisibleWorktrees(
    selectWorktreesByRepo(state),
    [],
    buildVisibleWorktreeOptionsFromState(state, statuses, repoMap)
  )
  const matches = (worktree: Worktree): boolean => {
    if (worktree.id !== worktreeId) {
      return false
    }
    if (!requestedHostId) {
      return true
    }
    const hostId = getWorktreeExecutionHostId(worktree, repoMap.get(worktree.repoId), defaultHostId)
    return normalizeExecutionHostId(hostId) === requestedHostId
  }
  if (
    state.hideStandaloneGitProjects &&
    !options?.ignoreStandaloneGitProjects &&
    worktrees.some((row) => row.isMainWorktree && matches(row))
  ) {
    return computeRenderedSidebarRows(
      state,
      statuses,
      worktrees,
      undefined,
      undefined,
      UNCOLLAPSED_GROUPS
    ).some((row) => row.type === 'item' && matches(row.worktree))
  }
  return worktrees.some(matches)
}
