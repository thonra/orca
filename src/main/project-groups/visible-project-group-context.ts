import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import { getProjectGroupSubtreeIds } from '../../shared/project/groups/project-groups'
import { groupForFolder } from '../bots/bot-task-workspace-groups'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import {
  runtimeVisibleFolderWorkspaces,
  runtimeVisibleProjectGroups,
  runtimeVisibleRepos
} from '../runtime/workspaces/catalog/runtime-visible-catalog'

type CatalogStore = Parameters<typeof runtimeVisibleProjectGroups>[0] &
  Pick<RuntimeStore, 'getFolderWorkspaces'>

export function readVisibleProjectGroupContext(
  store: NonNullable<CatalogStore>,
  scope: { groupId: string; executionHostId?: string }
) {
  const groups = runtimeVisibleProjectGroups(store)
  const matches = groups.filter(
    (row) =>
      row.id === scope.groupId &&
      (scope.executionHostId === undefined || getRepoExecutionHostId(row) === scope.executionHostId)
  )
  const row = matches.length === 1 ? matches[0] : undefined
  if (!row) {
    return null
  }
  const hostId = getRepoExecutionHostId(row)
  const scopeGroups = groups.filter((group) => getRepoExecutionHostId(group) === hostId)
  const subtree = getProjectGroupSubtreeIds(scopeGroups, row.id)
  const duplicatedIds = new Set(
    groups.filter((group) => getRepoExecutionHostId(group) !== hostId).map((group) => group.id)
  )
  const folderWorkspaces = runtimeVisibleFolderWorkspaces(store)
  const catalog = { projectGroups: groups, folderWorkspaces, repos: runtimeVisibleRepos(store) }
  const folders = folderWorkspaces.filter(
    (folder) =>
      !folder.isArchived &&
      subtree.has(folder.projectGroupId) &&
      (!duplicatedIds.has(folder.projectGroupId) ||
        groupForFolder(folder, groups)?.hostId === hostId)
  )
  return {
    group: { id: row.id, name: row.name, executionHostId: hostId },
    row,
    catalog,
    folders,
    subtree
  }
}
