import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { runtimeEnvironmentIdForWorkspaceOwner } from '@/lib/workspace/ownership/resolve-owner'
import { getBrowserPageRuntimeEnvironmentId } from '../../../../../shared/browser/browser-page-runtime-owner'
import {
  browserTabActionSnapshotResultSchema,
  type BrowserTabActionDocument
} from '../../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { readBrowserTabTreePage } from './browser-tab-tree-page-actions'
import { useBrowserTabTreeStore } from './browser-tab-tree-preferences'
import { sameBrowserTabTreeOwner, type BrowserTabTreePage } from './browser-tab-tree-model'
import { discoverBrowserTabTreeActionPages } from './browser-tab-tree-action-scope'
import { readActiveBrowserTabTree } from './browser-tab-tree-projection'

export type BrowserTabTreeActionSnapshot = Omit<BrowserTabActionDocument, 'documentRevision'> & {
  documentRevision: string | null
  pinned: boolean | null
  unloaded: boolean
  permissionDenied?: boolean
}

function readPinned(state: AppState, candidate: BrowserTabTreePage): boolean | null {
  const wrapper = state.unifiedTabsByWorktree[candidate.worktreeId]?.find(
    (tab) => tab.contentType === 'browser' && tab.entityId === candidate.workspaceId
  )
  if (!wrapper) {
    return null
  }
  if (wrapper.isPinned) {
    return true
  }
  const pins = Object.values(useBrowserTabTreeStore.getState().pinnedByWorkspace).flat()
  if (!pins.length) {
    return false
  }
  function branchContains(
    branches: ReturnType<typeof readActiveBrowserTabTree>,
    underPin: boolean
  ): boolean {
    for (const node of branches) {
      const pinned =
        underPin ||
        pins.some(
          (pin) =>
            sameBrowserTabTreeOwner(pin, node) &&
            (pin.kind === 'group'
              ? node.kind === 'group' && pin.groupId === node.groupId
              : node.kind !== 'group' &&
                pin.pageId === node.pageId &&
                pin.workspaceId === node.workspaceId)
        )
      if (
        pinned &&
        node.kind !== 'group' &&
        node.pageId === candidate.pageId &&
        node.workspaceId === candidate.workspaceId &&
        sameBrowserTabTreeOwner(node, candidate)
      ) {
        return true
      }
      if (branchContains(node.children, pinned)) {
        return true
      }
    }
    return false
  }
  const tree = readActiveBrowserTabTree()
  if (
    !discoverBrowserTabTreeActionPages(tree, candidate, 'tree').some(
      (page) =>
        page.pageId === candidate.pageId &&
        page.workspaceId === candidate.workspaceId &&
        sameBrowserTabTreeOwner(page, candidate)
    )
  ) {
    return null
  }
  return branchContains(tree, false)
}

export async function readBrowserTabTreeActionSnapshot(
  candidate: BrowserTabTreePage,
  signal?: AbortSignal,
  // Set `review` only when the person organizing these tabs is the only one who sees the result.
  { review, loadUnloaded = false }: { review?: true; loadUnloaded?: boolean } = {}
): Promise<BrowserTabTreeActionSnapshot | null> {
  const state = useAppStore.getState()
  const page = readBrowserTabTreePage(state, candidate)
  if (!page || signal?.aborted) {
    return null
  }
  const handle = state.remoteBrowserPageHandlesByPageId[page.id]
  const owner = runtimeEnvironmentIdForWorkspaceOwner(state, {
    workspaceId: candidate.worktreeId,
    hostId: candidate.executionHostId
  })
  if (owner.kind === 'ambiguous') {
    return null
  }
  const environmentId =
    handle?.environmentId || getBrowserPageRuntimeEnvironmentId(page, owner.environmentId)
  let document: BrowserTabActionDocument | null = null
  let unloaded = false
  let permissionDenied = false
  try {
    const localPage = page.remoteBrowserPageClientHosted === true
    const value = await callRuntimeRpc<unknown>(
      runtimeTargetForOwnerEnvironment(localPage ? null : environmentId),
      'browser.tabActionSnapshot',
      {
        worktree: toRuntimeWorktreeSelector(candidate.worktreeId),
        page: localPage ? page.id : (handle?.remotePageId ?? page.id),
        ...(loadUnloaded ? { loadUnloaded } : {}),
        ...(review ? { review } : {})
      },
      { signal, timeoutMs: loadUnloaded ? 30_000 : 15_000, suppressFeatureInteraction: true }
    )
    const result = browserTabActionSnapshotResultSchema.safeParse(value).data
    if (result && 'status' in result) {
      unloaded = true
    } else {
      document = result ?? null
    }
  } catch (error) {
    permissionDenied =
      error instanceof RuntimeRpcCallError &&
      (error.code === 'agent_browser_use_disabled' || error.code === 'browser_use_disabled')
  }
  const current = useAppStore.getState()
  const live = readBrowserTabTreePage(current, candidate)
  if (
    !live ||
    signal?.aborted ||
    live.createdAt !== page.createdAt ||
    (live.url !== page.url && (!loadUnloaded || document?.committedUrl !== live.url)) ||
    live.loading ||
    live.browserRuntimeEnvironmentId !== page.browserRuntimeEnvironmentId ||
    current.remoteBrowserPageHandlesByPageId[page.id] !== handle
  ) {
    return null
  }
  return {
    committedUrl: document?.committedUrl ?? live.url,
    documentRevision: document?.documentRevision ?? null,
    text: document?.text ?? null,
    heading: document?.heading,
    textCompleteness: document?.textCompleteness ?? 'unknown',
    navigationFingerprint: document?.navigationFingerprint,
    inputState: document?.inputState ?? 'unknown',
    partitionId: document?.partitionId ?? null,
    pinned: readPinned(current, candidate),
    permissionDenied,
    unloaded
  }
}
