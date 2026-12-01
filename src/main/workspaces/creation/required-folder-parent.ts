import type { WorktreeLineageResolution } from '../../runtime/workspaces/lineage/runtime-worktree-lineage-resolution'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import {
  FolderChildCreateRefusedError,
  type RequiredFolderParent
} from '../../../shared/folder-workspaces/folder-child-create'
import { getFolderWorkspaceHostId } from '../../../shared/folder-workspaces/folder-workspace-host-id'
import { getProjectGroupDefaultWorkingDirectory } from '../../../shared/project/groups/project-groups'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import type { Repo } from '../../../shared/repository/repo-types'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'

export function requiredFolderParentIsAvailable(
  store: Pick<RuntimeStore, 'getFolderWorkspaces' | 'getProjectGroups'>,
  required: RequiredFolderParent | undefined,
  parentWorkspace: string | undefined,
  repo: Repo
): boolean {
  if (!required) {
    return true
  }
  const [folder, duplicate] =
    store.getFolderWorkspaces?.().filter((row) => row.id === required.folderWorkspaceId) ?? []
  const hostId = getRepoExecutionHostId(repo)
  const groups = store.getProjectGroups?.() ?? []
  const [group, duplicateGroup] = groups.filter(
    (entry) => entry.id === required.projectGroupId && getRepoExecutionHostId(entry) === hostId
  )
  return Boolean(
    group &&
    !duplicateGroup &&
    getProjectGroupDefaultWorkingDirectory(group) &&
    repo.path === required.repoPath &&
    folder &&
    !duplicate &&
    !folder.isArchived &&
    !folder.botTaskItemId &&
    folder.projectGroupId === required.projectGroupId &&
    parentWorkspace === folderWorkspaceKey(required.folderWorkspaceId) &&
    getFolderWorkspaceHostId(folder, groups) === hostId &&
    !isFolderRepo(repo)
  )
}

export function assertRequiredFolderParent(
  ...args: Parameters<typeof requiredFolderParentIsAvailable>
): void {
  if (!requiredFolderParentIsAvailable(...args)) {
    throw new FolderChildCreateRefusedError(
      'The selected Folder is no longer available for this project.'
    )
  }
}

export function guardFolderParentForRuntimeCreate(
  store: Parameters<typeof requiredFolderParentIsAvailable>[0],
  repo: Repo,
  request: { requiredFolderParent?: RequiredFolderParent; lineage?: { parentWorkspace?: string } }
): (lineage: WorktreeLineageResolution) => WorktreeLineageResolution {
  const args = [
    store,
    request.requiredFolderParent,
    request.lineage?.parentWorkspace,
    repo
  ] as const
  assertRequiredFolderParent(...args)
  return (lineage) => {
    if (!requiredFolderParentIsAvailable(...args)) {
      return { kind: 'none', warnings: [] }
    }
    return request.requiredFolderParent && lineage.kind === 'lineage'
      ? { ...lineage, capture: { source: 'manual-action', confidence: 'explicit' } }
      : lineage
  }
}
