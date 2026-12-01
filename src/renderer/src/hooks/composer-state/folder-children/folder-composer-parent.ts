import { translate } from '@/i18n/i18n'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { AppState } from '@/store/types'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspaceCreateInput } from '../../../../../shared/folder-workspaces/folder-workspace-create'
import { getFolderWorkspaceHostId } from '../../../../../shared/folder-workspaces/folder-workspace-host-id'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'

export async function createComposerFolderParent(
  create: AppState['createFolderWorkspace'],
  input: FolderWorkspaceCreateInput,
  group: ProjectGroup,
  runtimeEnvironmentId: string | null,
  expectedEnvironmentPairingRevision: number | undefined
) {
  const hostId = getRepoExecutionHostId(group)
  const result = await create(
    {
      ...input,
      expectedProjectGroupHostId: runtimeEnvironmentId ? 'local' : hostId
    },
    { runtimeEnvironmentId, expectedEnvironmentPairingRevision }
  )
  const folder = result?.folderWorkspace
  if (
    folder &&
    (folder.projectGroupId !== group.id || getFolderWorkspaceHostId(folder, [group]) !== hostId)
  ) {
    throw new Error(
      translate(
        'workspace.folderChildren.unconfirmedFolder',
        'Orca could not confirm the new Folder’s project group and host.'
      )
    )
  }
  return result
}

export function folderCreateDefinitelyRefused(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined
  const detail = readIpcErrorDetail(cause ?? error)
  return Boolean(
    detail &&
    /^(invalid_folder_workspace_create_args|folder_workspace_(project_group_not_found|path_(missing|not_directory|unavailable))(?:$|:)|selector_ambiguous$)/.test(
      detail
    )
  )
}
