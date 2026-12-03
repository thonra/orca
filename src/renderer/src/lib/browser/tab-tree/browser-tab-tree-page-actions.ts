import { runtimeEnvironmentIdOrLocalUnlessTwin } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { captureWorkspaceEmptiedReaction } from '@/lib/workspace/tabs/close/workspace-emptied-reaction'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { guardPinnedTabClose } from '@/store/slices/tabs/closing/pinned-tab-close-guard'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { getBrowserPageRuntimeEnvironmentId } from '../../../../../shared/browser/browser-page-runtime-owner'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import { closeWorkspaceBrowserTab } from '../workspace/workspace-browser-tab-close'
import { sameBrowserTabTreeOwner, type BrowserTabTreePage } from './browser-tab-tree-model'
import { workspacePinTarget } from './browser-tab-tree-projection'
import {
  findAmbiguousWorktreeIds,
  getPaletteOwnershipWorktreeIds,
  isUnifiedTabOwnedByWorktree
} from '@/lib/workspace/ownership/unified-tab-host-ownership'

export function readBrowserTabTreePage(
  state: AppState,
  node: BrowserTabTreePage
): BrowserPage | undefined {
  const workspace = state.getKnownWorktreeById(node.worktreeId, node.executionHostId)
  if (!workspace || !sameBrowserTabTreeOwner(workspacePinTarget(workspace), node)) {
    return undefined
  }
  const tab = state.unifiedTabsByWorktree[node.worktreeId]?.find(
    (item) => item.contentType === 'browser' && item.entityId === node.workspaceId
  )
  if (
    !isUnifiedTabOwnedByWorktree(
      tab,
      workspace,
      findAmbiguousWorktreeIds(getPaletteOwnershipWorktreeIds(state))
    )
  ) {
    return undefined
  }
  return state.browserPagesByWorkspace[node.workspaceId]?.find(
    (page) =>
      page.id === node.pageId &&
      page.workspaceId === node.workspaceId &&
      page.worktreeId === node.worktreeId &&
      !page.docLocation
  )
}

export function closeBrowserTabTreePage(
  state: AppState,
  page: BrowserPage,
  restoreFocus: () => void
): void {
  const tab = (state.unifiedTabsByWorktree[page.worktreeId] ?? []).find(
    (item) => item.contentType === 'browser' && item.entityId === page.workspaceId
  )
  const pageOnly = (state.browserPagesByWorkspace[page.workspaceId]?.length ?? 0) > 1
  const whenEmptied = captureWorkspaceEmptiedReaction(page.worktreeId)
  guardPinnedTabClose({
    ...(pageOnly ? { scope: 'browser-page' } : {}),
    restoreFocus,
    isPinned: tab?.isPinned === true,
    tabLabel: page.title || page.url || tab?.label || '',
    unsentNotes: (state.browserAnnotationsByPageId[page.id]?.length ?? 0) > 0,
    onClose: () => {
      const current = useAppStore.getState()
      // A confirmation may outlive changes to the pages in its tab.
      const currentPages = current.browserPagesByWorkspace[page.workspaceId] ?? []
      if (!currentPages.some((item) => item.id === page.id)) {
        return
      }
      if (currentPages.length > 1) {
        current.closeBrowserPage(page.id)
        return
      }
      // Closing the last remaining page needs the whole-tab guard if its siblings closed meanwhile.
      if (pageOnly) {
        closeBrowserTabTreePage(current, page, restoreFocus)
        return
      }
      const plan = closeWorkspaceBrowserTab(page.worktreeId, page.workspaceId, tab?.id)
      if (plan.closesLocally && plan.localCloseReason !== 'cleanup') {
        whenEmptied()
      }
    }
  })
}

export async function reloadBrowserTabTreePage(state: AppState, page: BrowserPage): Promise<void> {
  const handle = state.remoteBrowserPageHandlesByPageId[page.id]
  const environmentId =
    handle?.environmentId ||
    getBrowserPageRuntimeEnvironmentId(
      page,
      runtimeEnvironmentIdOrLocalUnlessTwin(state, page.worktreeId)
    )
  await callRuntimeRpc(
    runtimeTargetForOwnerEnvironment(environmentId),
    'browser.reload',
    {
      worktree: toRuntimeWorktreeSelector(page.worktreeId),
      page: handle?.remotePageId ?? page.id
    },
    { timeoutMs: 30_000, suppressFeatureInteraction: true }
  )
}
