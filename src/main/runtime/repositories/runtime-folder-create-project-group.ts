import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import { getProjectGroupDefaultWorkingDirectory } from '../../../shared/project/groups/project-groups'
import { FolderWorkspaceCreateRefusedError } from '../../project-groups/folder-workspace-create-refusal'
import {
  folderWorkspacePathRefusal,
  getFolderWorkspacePathStatusForPath
} from '../../project-groups/folder-workspace-path-status'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import { refuseWslHostWindowsDrivePath } from '../terminal/launch/wsl-host-windows-drive-guard'
import type { RuntimeGroupFolderCreateInput } from '../workspaces/creation/runtime-group-folder-setup'

export function resolveFolderCreateProjectGroup(
  store: Pick<RuntimeStore, 'getProjectGroups'>,
  input: RuntimeGroupFolderCreateInput
) {
  const projectGroups = store.getProjectGroups?.() ?? []
  const [group, duplicate] = projectGroups.filter((entry) => entry.id === input.projectGroupId)
  if (duplicate) {
    throw new FolderWorkspaceCreateRefusedError('selector_ambiguous')
  }
  const folderPath =
    typeof input.folderPath === 'string' && input.folderPath.trim().length > 0
      ? input.folderPath
      : getProjectGroupDefaultWorkingDirectory(group)
  if (
    !group ||
    !folderPath ||
    (input.expectedProjectGroupHostId &&
      getRepoExecutionHostId(group) !== input.expectedProjectGroupHostId)
  ) {
    throw new FolderWorkspaceCreateRefusedError('folder_workspace_project_group_not_found')
  }
  return { group, folderPath, projectGroups }
}

export async function prepareFolderCreateProjectGroup(
  store: Pick<RuntimeStore, 'getProjectGroups' | 'getRepos'>,
  input: RuntimeGroupFolderCreateInput
) {
  const { group, folderPath, projectGroups } = resolveFolderCreateProjectGroup(store, input)
  if (folderPath === input.folderPath || group.defaultWorkingDirectory !== undefined) {
    // An explicit folder on a WSL host must not be a Windows drive; refused before any store write.
    await refuseWslHostWindowsDrivePath(folderPath)
  }
  const status = await getFolderWorkspacePathStatusForPath({
    folderPath,
    projectGroupId: group.id,
    connectionId: input.connectionId ?? group.connectionId ?? null,
    projectGroups,
    repos: store.getRepos()
  })
  const pathRefusal = folderWorkspacePathRefusal(status)
  if (pathRefusal) {
    throw new FolderWorkspaceCreateRefusedError(pathRefusal)
  }
  return { group, folderPath }
}
