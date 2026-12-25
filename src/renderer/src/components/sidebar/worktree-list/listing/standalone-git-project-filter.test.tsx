// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogProvider } from '@/components/dismiss/confirmation/confirmation-dialog'
import { TooltipProvider } from '@/components/ui/tooltip'
import { liftSidebarFiltersHidingWorktree } from '@/lib/workspace/activation/worktree-activation-sidebar-filters'
import { setWindowOwnershipSnapshot } from '@/lib/workspace/ownership/window-ownership-client'
import { useAppStore } from '@/store'
import { indexSidebarFeed } from '../../../../../../shared/sidebar-list/feed/sidebar-feed-index'
import { planSidebarFeedRows } from '../../../../../../shared/sidebar-list/feed/plan-sidebar-feed-rows'
import { buildWorkspaceRows } from '../../../../../../shared/sidebar-list/feed-facts/workspace-rows'
import { EMPTY_SIDEBAR_FEED_DOMAINS } from '../../../../../../shared/sidebar-feed-client/sidebar-feed-snapshot'
import { NO_WORKSPACE_ROW_FILTERS } from '../../../../../../shared/workspace-view/workspace-row-filters'
import { makeProjectGroup } from '../../workspace-creation/folder/folder-workspace-composer-submit-fixtures'
import { workspaceIdentityOf } from '../../../../../../shared/window-ownership/window-claims'
import { repo, worktree } from '../grouping/worktree-list-groups-test-fixtures'
import { useSidebarWorktreeFilters } from './use-filters'
import { getVisibleWorktreeShortcutTargets } from './visible-worktrees'
// Loads the list's lazy chunk up front.
import './WorktreeList'
import { WorktreeListGate } from './WorktreeListGate'

const checkout = { ...worktree, id: 'checkout', hostId: 'local', isMainWorktree: true } as const
const task = { ...worktree, id: 'task', hostId: 'local', path: '/tmp/orca-task' } as const

const listedIds = () => getVisibleWorktreeShortcutTargets().map(({ id }) => id)
const isFilterOn = () => useAppStore.getState().hideStandaloneGitProjects

function renderList(ownership = {}): void {
  vi.stubGlobal('api', {
    ownership,
    ui: { onToggleProjectsCollapse: () => () => {} },
    runtime: { call: async () => ({ ok: true, result: { bots: [] } }) }
  })
  render(
    <TooltipProvider>
      <ConfirmationDialogProvider>
        <WorktreeListGate
          visible
          scrollOffsetRef={{ current: 0 }}
          scrollAnchorRef={{ current: null }}
        />
      </ConfirmationDialogProvider>
    </TooltipProvider>
  )
}

beforeEach(() => {
  useAppStore.setState({
    groupBy: 'repo',
    showSleepingWorkspaces: true,
    hideStandaloneGitProjects: true,
    hasAppliedWorktreeListing: true,
    startupWorktreeRefreshCompleted: true,
    repos: [repo],
    worktreesByRepo: { [repo.id]: [checkout, task] }
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setWindowOwnershipSnapshot({ claims: [], ownerByWorkspace: {} })
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('shows the row of a hidden project once something opens it', () => {
  expect(listedIds()).toEqual(['task'])
  liftSidebarFiltersHidingWorktree(task)
  expect(isFilterOn()).toBe(true)

  liftSidebarFiltersHidingWorktree(checkout)
  expect(listedIds()).toEqual(['checkout', 'task'])
})

it('shows the row of a hidden project when the sidebar is asked to reveal it', () => {
  const { result } = renderHook(useSidebarWorktreeFilters)
  act(() => result.current.revealWorkspaceFilters(checkout))
  expect(listedIds()).toEqual(['checkout', 'task'])
})

it('offers Clear Filters when only this filter empties the list, and clears it', async () => {
  useAppStore.setState({
    projectGroups: [makeProjectGroup()],
    worktreesByRepo: { [repo.id]: [checkout] }
  })
  renderList()
  await userEvent.click(await screen.findByRole('button', { name: 'Clear Filters' }))
  expect(listedIds()).toEqual(['checkout'])
})

it('leaves a popped-out project window listing its project and the saved filter alone', async () => {
  useAppStore.setState({ worktreesByRepo: { [repo.id]: [checkout] } })
  setWindowOwnershipSnapshot({
    claims: [
      {
        windowKey: 'project-window',
        windowNumber: 2,
        claims: [{ kind: 'project', hostId: 'local', repoId: repo.id }]
      }
    ],
    ownerByWorkspace: { [workspaceIdentityOf('local', checkout.id)]: 'project-window' }
  })
  renderList({ windowKind: 'project', windowKey: 'project-window' })
  await screen.findByRole('listbox')

  const { result } = renderHook(useSidebarWorktreeFilters)
  expect(result.current.hasFilters).toBe(false)
  act(() => result.current.clearFilters())
  expect(isFilterOn()).toBe(true)
})

it('keeps hidden projects out of the rows main plans for the window', () => {
  const worktrees = [checkout, task]
  const repos = [repo, { ...repo, id: 'empty', path: '/tmp/empty' }]
  const domains = {
    ...EMPTY_SIDEBAR_FEED_DOMAINS,
    workspaces: buildWorkspaceRows({
      worktrees,
      folderWorkspaces: [],
      repos,
      lineageById: {}
    })
  }
  const planned = planSidebarFeedRows(
    domains,
    indexSidebarFeed(domains, repos),
    {
      repos,
      projectGroups: [],
      projectGrouping: { projects: [], projectHostSetups: [] }
    },
    {
      groupBy: 'repo',
      sortBy: 'manual',
      projectOrderBy: 'manual',
      collapsedGroups: new Set(),
      filters: NO_WORKSPACE_ROW_FILTERS,
      hideStandaloneGitProjects: true,
      workspaceHostScope: 'all',
      visibleWorkspaceHostIds: null,
      workspaceStatuses: [],
      pinnedDisplayPolicy: 'single-location',
      defaultHostId: 'local',
      hostLabelOverrides: new Map(),
      localHostLabel: 'Local'
    },
    ['local|checkout', 'local|task']
  )
  expect(planned.visibleWorktrees.map(({ id }) => id)).toEqual(['task'])
  expect([...planned.placeholderRepoIds]).toEqual([])
})
