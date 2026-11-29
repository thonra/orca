import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import type { BookmarkScope } from '../../../../shared/project/bookmarks/bookmark-contract'

export function readChromeBookmarkCatalog(): { target: BookmarkScope; label: string }[] {
  const state = useAppStore.getState()
  if (!state.workspaceSessionReady) {
    throw new Error('Wait for the Orca workspace list to load and reopen Send to Orca.')
  }
  const { projects } = getProjectHostSetupProjectionFromState(state)
  const hiddenRepoIds = new Set(state.repos.filter((repo) => repo.hiddenAt).map((repo) => repo.id))
  const groupCounts = new Map<string, number>()
  for (const group of state.projectGroups) {
    groupCounts.set(group.id, (groupCounts.get(group.id) ?? 0) + 1)
  }
  const groups = state.projectGroups.filter((group) => groupCounts.get(group.id) === 1)
  return [
    ...groups.map((group) => ({
      target: { kind: 'group' as const, id: group.id },
      label: translate('bookmarks.groupLabel', 'Group · {{name}}', { name: group.name })
    })),
    ...projects
      .filter(
        (project) =>
          !project.sourceRepoIds.length ||
          project.sourceRepoIds.some((id) => !hiddenRepoIds.has(id))
      )
      .map((project) => ({
        target: { kind: 'project' as const, id: project.id },
        label: translate('bookmarks.projectLabel', 'Project · {{name}}', {
          name: project.displayName
        })
      }))
  ]
}
