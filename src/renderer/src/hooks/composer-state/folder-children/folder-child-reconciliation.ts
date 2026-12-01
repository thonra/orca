import { translate } from '@/i18n/i18n'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'
import { refreshWorktreeLineageForTarget } from '@/store/slices/worktrees/metadata/worktree-lineage-refresh'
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
  const uncertain: FolderChildResult = existing ?? {
    kind: 'uncertain',
    request,
    message: translate(
      'workspace.folderChildren.uncertain',
      'Orca could not confirm whether Git created this worktree. Check again before making another checkout.'
    )
  }
  const target = ipcOrRuntimeTargetForHostId(executionHostId)
  const options = {
    executionHostId,
    forceFresh: true,
    requireAuthoritative: true,
    suppressRemoteLineageRefresh: true
  }
  try {
    if (
      !target ||
      parent.executionHostId !== executionHostId ||
      (target.kind === 'environment' && parent.pairingRevision === undefined) ||
      !parentPairingIsCurrent(parent) ||
      !(await useAppStore.getState().fetchWorktrees(repoId, options)) ||
      !parentPairingIsCurrent(parent)
    ) {
      return uncertain
    }
    const catalog = useAppStore.getState()
    const [worktree, duplicate] = (selectWorktreesByRepo(catalog)[repoId] ?? []).filter(
      (candidate) =>
        candidate.repoId === repoId &&
        candidate.folderChildRequestId === request.requestId &&
        catalog.getKnownWorktreeById(candidate.id, executionHostId) === candidate
    )
    if (
      !worktree?.instanceId ||
      duplicate ||
      (existing &&
        (existing.worktree.id !== worktree.id ||
          existing.worktree.instanceId !== worktree.instanceId))
    ) {
      return uncertain
    }
    const childKey = worktreeWorkspaceKey(worktree.id)
    const snapshot = await refreshWorktreeLineageForTarget(
      target,
      useAppStore.setState,
      useAppStore.getState,
      { requireCompleteSnapshot: true, expectedEnvironmentPairingRevision: parent.pairingRevision }
    )
    const current = useAppStore.getState()
    const observedChild = current.getKnownWorktreeById(worktree.id, executionHostId)
    if (
      !parentPairingIsCurrent(parent) ||
      observedChild?.instanceId !== worktree.instanceId ||
      observedChild.repoId !== repoId ||
      observedChild.folderChildRequestId !== request.requestId
    ) {
      return uncertain
    }
    const crossStoreLineage = snapshot.crossStoreLineageByChildKey
    if (!crossStoreLineage) {
      return uncertain
    }
    const hasCrossStoreParent = Object.hasOwn(crossStoreLineage, childKey)
    // Check the owner's reply as well as the projection, where a concurrent local write wins.
    if (
      !hasCrossStoreParent &&
      hasExactFolderParent(
        worktree,
        parent.folderWorkspaceId,
        snapshot.workspaceLineageByChildKey[childKey]
      ) &&
      hasExactFolderParent(
        worktree,
        parent.folderWorkspaceId,
        current.workspaceLineageByChildKey[childKey]
      )
    ) {
      return { kind: 'created', warning: existing?.warning }
    }
    const unattached = {
      kind: 'unattached' as const,
      request,
      worktree,
      warning: existing?.warning,
      message: unattachedMessage()
    }
    if (
      !existing ||
      hasCrossStoreParent ||
      Object.hasOwn(snapshot.workspaceLineageByChildKey, childKey) ||
      Object.hasOwn(snapshot.worktreeLineageById, worktree.id) ||
      !parentIsAvailable(parent)
    ) {
      return unattached
    }
    // Compare against an empty parent on the owning host so a newer manual move stands.
    const receipt = await current.assignWorktreeParent(worktree.id, {
      executionHostId,
      parentWorktreeId: folderWorkspaceKey(parent.folderWorkspaceId),
      ifParentWorkspace: null,
      ifWorktreeInstanceId: worktree.instanceId
    })
    return parentPairingIsCurrent(parent) &&
      hasExactFolderParent(worktree, parent.folderWorkspaceId, receipt)
      ? { kind: 'created', warning: existing.warning }
      : unattached
  } catch {
    return uncertain
  }
}
