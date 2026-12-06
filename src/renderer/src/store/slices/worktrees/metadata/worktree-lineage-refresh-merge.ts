import type { StateCreator } from 'zustand'
import type { AppState } from '../../../types'
import type {
  WorkspaceLineage,
  WorktreeLineage
} from '../../../../../../shared/worktree/lineage-types'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { OWN_LINEAGE_STORE_KEY } from '../../../../../../shared/worktree/lineage/cross-store-lineage-resolution'
import { withStoreCrossStoreLineage, type HostLineageList } from './cross-store-lineage-state'
import { mergeLineageForHost, mergeWorkspaceLineageForHost } from './worktree-lineage-host-merge'

/** Per-row baseline the reply is merged against, so any local write since then outranks it. */
type LineageAtRequestStart = {
  worktreeLineageById: Readonly<Record<string, WorktreeLineage>>
  workspaceLineageByChildKey: Readonly<Record<string, WorkspaceLineage>>
  crossStoreLineageByStoreKey?: AppState['crossStoreLineageByStoreKey']
}

export function captureLineageAtRequestStart(
  state: Pick<
    AppState,
    'worktreeLineageById' | 'workspaceLineageByChildKey' | 'crossStoreLineageByStoreKey'
  >
): LineageAtRequestStart {
  return {
    crossStoreLineageByStoreKey: state.crossStoreLineageByStoreKey,
    worktreeLineageById: state.worktreeLineageById,
    workspaceLineageByChildKey: state.workspaceLineageByChildKey
  }
}

export function applyHostLineageRefresh(
  set: Parameters<StateCreator<AppState>>[0],
  hostId: ExecutionHostId,
  lineage: HostLineageList,
  lineageAtRequestStart?: LineageAtRequestStart,
  storeKey = OWN_LINEAGE_STORE_KEY
): void {
  set((s) => {
    const crossStore = withStoreCrossStoreLineage(s, storeKey, lineage, lineageAtRequestStart)
    const worktreeLineageById = mergeLineageForHost(
      s,
      hostId,
      lineage.worktreeLineageById,
      lineageAtRequestStart?.worktreeLineageById
    )
    const workspaceLineageByChildKey = mergeWorkspaceLineageForHost(
      s,
      hostId,
      lineage.workspaceLineageByChildKey,
      lineageAtRequestStart?.workspaceLineageByChildKey
    )
    if (
      worktreeLineageById === s.worktreeLineageById &&
      workspaceLineageByChildKey === s.workspaceLineageByChildKey &&
      Object.keys(crossStore).length === 0
    ) {
      return s
    }
    return { worktreeLineageById, workspaceLineageByChildKey, ...crossStore }
  })
}
