import { callRuntimeRpc } from '../../../../runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  WorkspaceLineage,
  WorktreeLineage
} from '../../../../../../shared/worktree/lineage-types'
import type { HostLineageList } from './cross-store-lineage-state'
import type { BackgroundRuntimeRefreshOptions } from '../listing/worktree-slice-types'

export type WorktreeLineageListOptions = BackgroundRuntimeRefreshOptions & {
  requireCompleteSnapshot?: boolean
  expectedEnvironmentPairingRevision?: number
}

function isLineageRecordMap(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function listWorktreeLineageForRuntime(
  target: RuntimeClientTarget,
  options: WorktreeLineageListOptions = {}
): Promise<HostLineageList> {
  type LineageListResponse = {
    lineage?: Record<string, WorktreeLineage>
    workspaceLineage?: Record<string, WorkspaceLineage>
    crossStoreLineage?: Record<string, unknown>
    installationId?: string
  }
  const normalizeLineageResponse = (
    value: Record<string, WorktreeLineage> | LineageListResponse
  ): HostLineageList =>
    Object.hasOwn(value, 'lineage') || Object.hasOwn(value, 'workspaceLineage')
      ? {
          worktreeLineageById: (value as LineageListResponse).lineage ?? {},
          workspaceLineageByChildKey: (value as LineageListResponse).workspaceLineage ?? {},
          crossStoreLineageByChildKey: (value as LineageListResponse).crossStoreLineage,
          installationId: (value as LineageListResponse).installationId
        }
      : {
          worktreeLineageById: value as Record<string, WorktreeLineage>,
          workspaceLineageByChildKey: {}
        }
  const value =
    target.kind === 'local'
      ? await window.api.worktrees.listLineage()
      : await callRuntimeRpc<LineageListResponse>(target, 'worktree.lineageList', undefined, {
          timeoutMs: 15_000,
          reuseRecentCompatibilityFailure: options.reuseRecentCompatibilityFailure,
          expectedEnvironmentPairingRevision: options.expectedEnvironmentPairingRevision
        })
  if (
    options.requireCompleteSnapshot &&
    ![value?.lineage, value?.workspaceLineage, value?.crossStoreLineage].every(isLineageRecordMap)
  ) {
    throw new Error('The owner did not return a complete workspace lineage snapshot.')
  }
  return normalizeLineageResponse(value)
}
