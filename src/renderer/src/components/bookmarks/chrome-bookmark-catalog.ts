import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import type { AppState } from '@/store/types'
import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { BookmarkScope } from '../../../../shared/project/bookmarks/bookmark-contract'
import type { ProjectGroup } from '../../../../shared/project/groups/project-group-types'
import { getProjectGroupExecutionHostIdForRows } from '../../../../shared/sidebar-list/hosts/host-filtering'

type Destination = { target: BookmarkScope; label: string; qualifiers: string[] }

function groupAncestors(group: ProjectGroup, groups: Map<string, ProjectGroup>): string {
  const names: string[] = []
  const visited = new Set([group.id])
  let parentId = group.parentGroupId
  while (parentId && !visited.has(parentId)) {
    const parent = groups.get(parentId)
    if (!parent) {
      break
    }
    names.push(parent.name)
    visited.add(parentId)
    parentId = parent.parentGroupId
  }
  return names.toReversed().join(' / ')
}

function duplicatedLabels(destinations: Destination[]): Set<string> {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const { label } of destinations) {
    if (seen.has(label)) {
      duplicates.add(label)
    }
    seen.add(label)
  }
  return duplicates
}

export function chromeBookmarkDestinations(
  state: AppState
): { target: BookmarkScope; label: string }[] {
  const { projects, setups } = getProjectHostSetupProjectionFromState(state)
  const hiddenRepoIds = new Set(state.repos.filter((repo) => repo.hiddenAt).map((repo) => repo.id))
  const groupCounts = new Map<string, number>()
  for (const group of state.projectGroups) {
    groupCounts.set(group.id, (groupCounts.get(group.id) ?? 0) + 1)
  }
  const groups = state.projectGroups.filter((group) => groupCounts.get(group.id) === 1)
  const groupsById = new Map(groups.map((group) => [group.id, group]))
  const uniqueProjects = [...new Map(projects.map((project) => [project.id, project])).values()]
  const destinations: Destination[] = [
    ...groups.map((group): Destination => ({
      target: { kind: 'group', id: group.id },
      label: translate('bookmarks.groupLabel', 'Group · {{name}}', { name: group.name }),
      qualifiers: [
        groupAncestors(group, groupsById) || translate('bookmarks.topLevel', 'Top level'),
        group.parentPath ||
          selectExecutionHostDisplayLabel(
            state,
            getProjectGroupExecutionHostIdForRows(group, LOCAL_EXECUTION_HOST_ID)
          )
      ]
    })),
    ...uniqueProjects
      .filter(
        (project) =>
          !project.sourceRepoIds.length ||
          project.sourceRepoIds.some((id) => !hiddenRepoIds.has(id))
      )
      .map((project): Destination => {
        const setup = setups
          .filter((entry) => entry.projectId === project.id && entry.path)
          .sort((a, b) => a.hostId.localeCompare(b.hostId) || a.path.localeCompare(b.path))[0]
        const provider = project.providerIdentity
        const remote =
          project.gitRemoteIdentity?.canonicalKey ??
          (provider ? [provider.host, provider.owner, provider.repo].filter(Boolean).join('/') : '')
        return {
          target: { kind: 'project', id: project.id },
          label: translate('bookmarks.projectLabel', 'Project · {{name}}', {
            name: project.displayName
          }),
          qualifiers: [
            remote,
            setup?.path,
            setup ? selectExecutionHostDisplayLabel(state, setup.hostId) : undefined
          ].filter((value): value is string => !!value)
        }
      })
  ]
  for (let pass = 0; pass < 4; pass++) {
    const duplicates = duplicatedLabels(destinations)
    if (!duplicates.size) {
      break
    }
    for (const entry of destinations) {
      if (duplicates.has(entry.label)) {
        entry.label += ` · ${entry.qualifiers.shift() ?? entry.target.id}`
      }
    }
  }
  return destinations.map(({ target, label }) => ({ target, label }))
}

export function readChromeBookmarkCatalog(): ReturnType<typeof chromeBookmarkDestinations> {
  const state = useAppStore.getState()
  if (!state.workspaceSessionReady) {
    throw new Error('Wait for the Orca workspace list to load and reopen Send to Orca.')
  }
  return chromeBookmarkDestinations(state)
}
