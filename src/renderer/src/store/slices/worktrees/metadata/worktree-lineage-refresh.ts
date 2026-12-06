import {
  applyHostLineageRefresh,
  captureLineageAtRequestStart
} from './worktree-lineage-refresh-merge'
import type { StateCreator } from 'zustand'
import type { AppState } from '../../../types'
import type { WorktreeLineage } from '../../../../../../shared/worktree/lineage-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { callRuntimeRpc } from '../../../../runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getRuntimeTargetHostId,
  type HostRoute
} from '../../../../runtime/rpc/targets/runtime-client-target'
import { toRuntimeWorktreeSelector } from '../../../../runtime/rpc/targets/runtime-worktree-selector'
import {
  lineageStoreKeyOfTarget,
  withoutChildCrossStoreLineage,
  type HostLineageList
} from './cross-store-lineage-state'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { replaceWorktreeInRepoLists } from '../listing/worktree-owner-settings'
import {
  withRepoHostOwnership,
  worktreeHostMatchOptions,
  worktreeMatchesHost
} from '../listing/worktree-host-ownership'
import {
  projectWorktreeLineageToWorkspaceLineage,
  withWorkspaceLineage
} from './workspace-lineage-update-projection'
import {
  listWorktreeLineageForRuntime,
  type WorktreeLineageListOptions
} from './worktree-lineage-list'
import { beginWorktreeLineageRefresh } from './worktree-lineage-readiness'
import { getRuntimeEnvironmentRevision } from '../../../../runtime/rpc/environment-revisions/runtime-environment-revision'
import { runtimeEnvironmentPairingChangedError } from '../../../../runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'
import {
  fetchWorktreeLineagePayload,
  runCoalescedLocalLineageRefresh,
  type LocalLineageMergeInputs
} from './local-worktree-lineage-refresh'
import type {
  WorktreeLineageUpdateResult,
  WorktreeWithLineage
} from '../listing/worktree-slice-types'

type LineageRefreshState = LocalLineageMergeInputs & Pick<AppState, 'crossStoreLineageByStoreKey'>

export { applyHostLineageRefresh } from './worktree-lineage-refresh-merge'

export async function setWorktreeLineageForRuntime(
  route: HostRoute,
  worktreeId: string,
  args: {
    parentWorktreeId?: string
    noParent?: boolean
    ifParentWorkspace?: string | null
    ifWorktreeInstanceId?: string
  }
): Promise<WorktreeLineageUpdateResult> {
  const { target } = route
  if (target.kind === 'local') {
    return {
      target,
      hostId: route.at,
      ...(await window.api.worktrees.updateLineage({ worktreeId, ...args }))
    }
  }
  const result = await callRuntimeRpc<{ worktree: WorktreeWithLineage }>(
    target,
    'worktree.set',
    {
      worktree: toRuntimeWorktreeSelector(worktreeId),
      ...(args.parentWorktreeId
        ? { parentWorktree: toRuntimeWorktreeSelector(args.parentWorktreeId) }
        : {}),
      ...(args.noParent === true ? { noParent: true } : {}),
      ...(args.ifParentWorkspace !== undefined
        ? { ifParentWorkspace: args.ifParentWorkspace }
        : {}),
      ifWorktreeInstanceId: args.ifWorktreeInstanceId
    },
    { timeoutMs: 15_000 }
  )
  return {
    target,
    hostId: getRuntimeTargetHostId(target),
    lineage: result.worktree.lineage ?? null,
    ...(result.worktree.workspaceLineage !== undefined
      ? { workspaceLineage: result.worktree.workspaceLineage }
      : {}),
    updatedRemoteWorktree: result.worktree
  }
}

/** Projects a local write onto this host's rows only; a same-id twin on a server keeps its own. */
export function projectLocalWorktreeLineageUpdate(
  state: Pick<AppState, 'repos' | 'worktreesByRepo'>,
  hostId: ExecutionHostId,
  worktreeId: string,
  lineage: WorktreeLineage | null
): Record<string, Worktree[]> {
  const { worktreesByRepo } = state
  let nextByRepo = worktreesByRepo
  for (const [repoId, worktrees] of Object.entries(worktreesByRepo)) {
    const options = worktreeHostMatchOptions(state, repoId, hostId)
    let repoChanged = false
    const projected = worktrees.map((worktree) => {
      if (!worktreeMatchesHost(worktree, hostId, options)) {
        return worktree
      }
      const current = worktree as WorktreeWithLineage
      const hadChild = current.childWorktreeIds?.includes(worktreeId) ?? false
      const isParent =
        lineage?.parentWorktreeId === worktree.id &&
        lineage.parentWorktreeInstanceId === worktree.instanceId
      let childWorktreeIds = current.childWorktreeIds
      if (hadChild) {
        childWorktreeIds = childWorktreeIds?.filter((id) => id !== worktreeId)
      }
      if (isParent && !childWorktreeIds?.includes(worktreeId)) {
        childWorktreeIds = [...(childWorktreeIds ?? []), worktreeId]
      }
      if (worktree.id === worktreeId) {
        repoChanged = true
        return {
          ...worktree,
          parentWorktreeId: lineage?.parentWorktreeId ?? null,
          lineage
        }
      }
      if (hadChild || isParent) {
        repoChanged = true
        return { ...worktree, childWorktreeIds }
      }
      return worktree
    })
    if (repoChanged) {
      if (nextByRepo === worktreesByRepo) {
        nextByRepo = { ...worktreesByRepo }
      }
      nextByRepo[repoId] = projected
    }
  }
  return nextByRepo
}

export function applyWorktreeLineageUpdate(
  set: Parameters<StateCreator<AppState>>[0],
  worktreeId: string,
  result: WorktreeLineageUpdateResult
): void {
  set((s) => {
    const next = { ...s.worktreeLineageById }
    if (result.lineage) {
      next[worktreeId] = result.lineage
    } else {
      delete next[worktreeId]
    }
    // Why the result's host: focus can name the twin of a row another host just answered for.
    const worktreesByRepo =
      result.target.kind === 'local'
        ? projectLocalWorktreeLineageUpdate(s, result.hostId, worktreeId, result.lineage)
        : result.updatedRemoteWorktree
          ? replaceWorktreeInRepoLists(
              s,
              withRepoHostOwnership(result.updatedRemoteWorktree, result.hostId),
              result.hostId
            )
          : s.worktreesByRepo
    return {
      // The host clears a child's cross-store parent on every same-store set or remove.
      crossStoreLineageByStoreKey: withoutChildCrossStoreLineage(s, result.target, worktreeId),
      worktreeLineageById: next,
      // Older hosts report only the worktree lineage, which is the workspace record's projection.
      workspaceLineageByChildKey:
        result.workspaceLineage !== undefined
          ? withWorkspaceLineage(s.workspaceLineageByChildKey, worktreeId, result.workspaceLineage)
          : projectWorktreeLineageToWorkspaceLineage(
              worktreeId,
              result.lineage,
              s.workspaceLineageByChildKey
            ),
      worktreesByRepo,
      sortEpoch: s.sortEpoch + 1
    }
  })
}

export function refreshWorktreeLineageForTarget(
  target: RuntimeClientTarget,
  set: Parameters<StateCreator<AppState>>[0],
  getState: () => LineageRefreshState,
  options: WorktreeLineageListOptions & { requireCompleteSnapshot: true }
): Promise<HostLineageList>
export function refreshWorktreeLineageForTarget(
  target: RuntimeClientTarget,
  set: Parameters<StateCreator<AppState>>[0],
  getState: () => LineageRefreshState,
  options?: WorktreeLineageListOptions
): Promise<HostLineageList | undefined>
export async function refreshWorktreeLineageForTarget(
  target: RuntimeClientTarget,
  set: Parameters<StateCreator<AppState>>[0],
  getState: () => LineageRefreshState,
  options: WorktreeLineageListOptions = {}
): Promise<HostLineageList | undefined> {
  const finish = beginWorktreeLineageRefresh(getState, target)
  let succeeded = false
  try {
    if (target.kind === 'local' && !options.requireCompleteSnapshot) {
      await runCoalescedLocalLineageRefresh(getState, async (sinceRevision) => {
        const lineageAtRequestStart = captureLineageAtRequestStart(getState())
        const result = await fetchWorktreeLineagePayload(target, options, sinceRevision)
        const current = getState()
        // Rows written mid-request outrank the reply, so the store no longer mirrors its revision.
        const writtenDuringRequest =
          current.worktreeLineageById !== lineageAtRequestStart.worktreeLineageById ||
          current.workspaceLineageByChildKey !== lineageAtRequestStart.workspaceLineageByChildKey ||
          current.crossStoreLineageByStoreKey !== lineageAtRequestStart.crossStoreLineageByStoreKey
        if (result.unchanged) {
          return writtenDuringRequest ? undefined : (result.revision ?? sinceRevision)
        }
        applyHostLineageRefresh(
          set,
          getRuntimeTargetHostId(target),
          result.list,
          lineageAtRequestStart,
          lineageStoreKeyOfTarget(target)
        )
        return writtenDuringRequest ? undefined : result.revision
      })
      succeeded = true
      return
    }
    const lineageAtRequestStart = captureLineageAtRequestStart(getState())
    const lineage = await listWorktreeLineageForRuntime(target, options)
    const revision = options.expectedEnvironmentPairingRevision
    if (
      target.kind === 'environment' &&
      revision !== undefined &&
      getRuntimeEnvironmentRevision(target.environmentId) !== revision
    ) {
      throw runtimeEnvironmentPairingChangedError()
    }
    const storeKey = lineageStoreKeyOfTarget(target)
    applyHostLineageRefresh(
      set,
      getRuntimeTargetHostId(target),
      lineage,
      lineageAtRequestStart,
      storeKey
    )
    succeeded = true
    return lineage
  } finally {
    finish(succeeded)
  }
}

export async function refreshRemoteWorktreeLineageBestEffort(
  target: RuntimeClientTarget | null,
  set: (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void,
  getState: () => LineageRefreshState
): Promise<void> {
  if (target?.kind !== 'environment') {
    return
  }
  try {
    await refreshWorktreeLineageForTarget(target, set, getState, {
      reuseRecentCompatibilityFailure: true
    })
  } catch (err) {
    // Why: lineage is supplemental, so a remote timeout here must not discard a successful worktree refresh.
    console.error('Failed to fetch worktree lineage:', err)
  }
}
