import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  folderWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../../../shared/workspace/identity/workspace-scope'
import type { FolderChildRequest, FolderChildResult } from './folder-child-draft'
import {
  parentPairingIsCurrent,
  parentIsAvailable,
  hasExactFolderParent,
  unattachedMessage,
  type CreatedFolderTarget
} from './folder-child-parent'

/** A catalog match requires the persisted request marker as well as the exact repository and host. */
export async function reconcileFolderChild(
  parent: CreatedFolderTarget,
  request: FolderChildRequest,
  existing?: Extract<FolderChildResult, { kind: 'unattached' }>
): Promise<FolderChildResult> {
  const { repoId, executionHostId } = request.project
  const store = useAppStore.getState()
  const uncertain: FolderChildResult = existing ?? {
    kind: 'uncertain',
    request,
    message: translate(
      'workspace.folderChildren.uncertain',
      'Orca could not confirm whether Git created this worktree. Check again before making another checkout.'
    )
  }
  const options = { executionHostId, forceFresh: true, requireAuthoritative: true }
  try {
    if (!parentPairingIsCurrent(parent) || !(await store.fetchWorktrees(repoId, options))) {
      return uncertain
    }
    await store.fetchWorktreeLineage({ executionHostId })
    if (!parentPairingIsCurrent(parent)) {
      return uncertain
    }
    const current = useAppStore.getState()
    const [worktree, duplicate] = (selectWorktreesByRepo(current)[repoId] ?? []).filter(
      (candidate) =>
        candidate.folderChildRequestId === request.requestId &&
        current.getKnownWorktreeById(candidate.id, executionHostId) === candidate
    )
    if (
      !worktree ||
      duplicate ||
      (existing &&
        (existing.worktree.id !== worktree.id ||
          existing.worktree.instanceId !== worktree.instanceId))
    ) {
      return uncertain
    }
    const childKey = worktreeWorkspaceKey(worktree.id)
    const lineage = current.workspaceLineageByChildKey[childKey]
    if (hasExactFolderParent(worktree, parent.folderWorkspaceId, lineage)) {
      return { kind: 'created', warning: existing?.warning }
    }
    const unattached = {
      kind: 'unattached' as const,
      request,
      worktree,
      warning: existing?.warning,
      message: unattachedMessage()
    }
    if (!existing || !worktree.instanceId || !parentIsAvailable(parent) || lineage) {
      return unattached
    }
    // Compare against an empty parent on the owning host so a newer manual move stands.
    await current.assignWorktreeParent(worktree.id, {
      executionHostId,
      parentWorktreeId: folderWorkspaceKey(parent.folderWorkspaceId),
      ifParentWorkspace: null,
      ifWorktreeInstanceId: worktree.instanceId
    })
    const update = useAppStore.getState()
    return hasExactFolderParent(
      worktree,
      parent.folderWorkspaceId,
      update.workspaceLineageByChildKey[childKey]
    )
      ? { kind: 'created', warning: existing.warning }
      : unattached
  } catch {
    return uncertain
  }
}
