import { translate } from '@/i18n/i18n'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { useAppStore } from '@/store/index'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  folderWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../../../shared/workspace/identity/workspace-scope'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { WorkspaceLineage } from '../../../../../shared/worktree/lineage-types'
import type { FolderComposerTarget } from './folder-child-draft'

export type CreatedFolderTarget = FolderComposerTarget & {
  folderWorkspaceId: string
  pairingRevision?: number
}

export function parentPairingIsCurrent(parent: CreatedFolderTarget): boolean {
  const host = parseExecutionHostId(parent.executionHostId)
  return (
    host?.kind !== 'runtime' ||
    getRuntimeEnvironmentRevision(host.environmentId) === parent.pairingRevision
  )
}

export function hasExactFolderParent(
  child: Pick<Worktree, 'id' | 'instanceId'>,
  folderWorkspaceId: string,
  lineage: WorkspaceLineage | null | undefined
): boolean {
  return (
    Boolean(child.instanceId) &&
    lineage?.childWorkspaceKey === worktreeWorkspaceKey(child.id) &&
    lineage.childInstanceId === child.instanceId &&
    lineage.parentWorkspaceKey === folderWorkspaceKey(folderWorkspaceId) &&
    lineage.parentInstanceId === folderWorkspaceId
  )
}

export function parentIsAvailable(parent: CreatedFolderTarget): boolean {
  if (!parentPairingIsCurrent(parent)) {
    return false
  }
  const folder = selectFolderWorkspaceOnHost(
    useAppStore.getState(),
    parent.folderWorkspaceId,
    parent.executionHostId
  )
  return Boolean(
    folder &&
    folder.projectGroupId === parent.projectGroupId &&
    !folder.isArchived &&
    !folder.botTaskItemId
  )
}

export function unattachedMessage(): string {
  return translate(
    'workspace.folderChildren.unattached',
    'Worktree created. Orca could not confirm its Folder link.'
  )
}
