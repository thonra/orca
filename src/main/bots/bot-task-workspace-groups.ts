import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import { getFolderWorkspaceHostId } from '../../shared/folder-workspaces/folder-workspace-host-id'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import { getProjectGroupIds } from '../../shared/project/groups/project-group-membership'
import type { ProjectGroup } from '../../shared/project/groups/project-group-types'
import type { Repo } from '../../shared/repository/repo-types'
import type { TaskWorkspacePlacement } from '../../shared/rpc-contract/orchestration/task-workspace-routing-params'

export function groupForFolder(folder: FolderWorkspace, groups: readonly ProjectGroup[]) {
  const hostId = getFolderWorkspaceHostId(folder, groups)
  const matching = groups.filter(
    (row) => row.id === folder.projectGroupId && getRepoExecutionHostId(row) === hostId
  )
  const group = matching.length === 1 ? matching[0] : undefined
  return group && { id: group.id, name: group.name, hostId }
}

export function isInTaskGroup(
  repo: Repo,
  group: TaskWorkspacePlacement['group'],
  groups: readonly ProjectGroup[]
): boolean {
  if (getRepoExecutionHostId(repo) !== group.hostId) {
    return false
  }
  const seen = new Set<string>()
  const pending = getProjectGroupIds(repo)
  for (let id = pending.pop(); id; id = pending.pop()) {
    if (id === group.id) {
      return true
    }
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    const parent = groups.find(
      (row) => row.id === id && getRepoExecutionHostId(row) === group.hostId
    )?.parentGroupId
    if (parent) {
      pending.push(parent)
    }
  }
  return false
}
