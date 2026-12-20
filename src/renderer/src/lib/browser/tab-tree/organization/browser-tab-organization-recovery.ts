import { afterPendingEntityTabs } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreePage,
  type BrowserTabTreePosition,
  type BrowserTabTreePinTarget
} from '../browser-tab-tree-model'
import { useBrowserTabTreeStore } from '../browser-tab-tree-preferences'
import { workspacePinTarget } from '../browser-tab-tree-projection'

export type ClosedOrganizationPage = {
  page: BrowserTabTreePage
  committedUrl: string
  title: string
  position: BrowserTabTreePosition | undefined
}

export function canRestoreBrowserOrganizationPage(
  state: AppState,
  page: BrowserTabTreePage
): boolean {
  const owner = state.getKnownWorktreeById(page.worktreeId, page.executionHostId)
  if (!owner || owner.isArchived || !sameBrowserTabTreeOwner(workspacePinTarget(owner), page)) {
    return false
  }
  const profileId = page.sessionProfileId
  if (!profileId || profileId === 'default') {
    return true
  }
  const profile = state.browserSessionProfilesByHostId[LOCAL_EXECUTION_HOST_ID]?.find(
    (item) => item.id === profileId
  )
  return !!profile && (!page.sessionPartition || profile.partition === page.sessionPartition)
}

export async function restoreBrowserOrganizationPages(
  closed: readonly ClosedOrganizationPage[]
): Promise<ClosedOrganizationPage[]> {
  const remaining: ClosedOrganizationPage[] = []
  const restoredTabs = new Map<string, string>()
  for (const entry of closed) {
    const { page, committedUrl, title, position } = entry
    const state = useAppStore.getState()
    if (!canRestoreBrowserOrganizationPage(state, page)) {
      remaining.push(entry)
      continue
    }
    const profileId = page.sessionProfileId ?? null
    const partition = page.sessionPartition ?? null
    const workspaceId = restoredTabs.get(page.workspaceId) ?? page.workspaceId
    const workspace = state.browserTabsByWorktree[page.worktreeId]?.find(
      (tab) =>
        tab.id === workspaceId &&
        (tab.sessionProfileId ?? null) === profileId &&
        (tab.sessionPartition ?? null) === partition
    )
    let pageId: string | null | undefined
    try {
      if (workspace) {
        pageId = state.createBrowserPage(workspace.id, committedUrl, {
          activate: false,
          title,
          browserRuntimeEnvironmentId: null
        })?.id
      } else {
        const restored = state.createBrowserTab(page.worktreeId, committedUrl, {
          activate: false,
          executionHostId: page.executionHostId,
          sessionProfileId: profileId,
          sessionPartition: partition,
          browserRuntimeEnvironmentId: null,
          title
        })
        restoredTabs.set(page.workspaceId, restored.id)
        pageId = restored.activePageId
      }
    } catch {
      // Keep the receipt available for retry if its workspace cannot accept new browser tabs.
    }
    const restoredWorkspaceId = restoredTabs.get(page.workspaceId) ?? workspaceId
    await new Promise<void>((resolve) =>
      afterPendingEntityTabs(page.worktreeId, restoredWorkspaceId, resolve)
    )
    if (
      !pageId ||
      !useAppStore
        .getState()
        .browserPagesByWorkspace[restoredWorkspaceId]?.some((item) => item.id === pageId)
    ) {
      remaining.push(entry)
    } else if (position) {
      const id = pageId
      useBrowserTabTreeStore.setState((current) => ({
        positions: { ...current.positions, [id]: position }
      }))
    }
  }
  return remaining
}

let lastClosedBatch: { owner: BrowserTabTreePinTarget; pages: ClosedOrganizationPage[] } | undefined

export function readBrowserOrganizationBatch(
  owner: BrowserTabTreePinTarget
): readonly ClosedOrganizationPage[] {
  return lastClosedBatch && sameBrowserTabTreeOwner(lastClosedBatch.owner, owner)
    ? lastClosedBatch.pages
    : []
}

export function saveBrowserOrganizationBatch(
  owner: BrowserTabTreePinTarget,
  pages: ClosedOrganizationPage[]
): void {
  lastClosedBatch = pages.length ? { owner, pages } : undefined
}
