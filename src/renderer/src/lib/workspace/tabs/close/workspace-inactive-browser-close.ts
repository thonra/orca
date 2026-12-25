import { localCloseBlock } from '@/lib/browser/tab-tree/organization/browser-tab-organization-protection'
import { webviewRegistry } from '@/components/browser-pane/host-guest/webview-registry'
import type { BrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-model'
import { useAppStore } from '@/store'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TabNamingOwner } from '../workspace-tab-naming-candidates'
import { discoverBrowserTabTreeActionPages } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import { readBrowserTabTreeActionSnapshot } from '@/lib/browser/tab-tree/browser-tab-tree-action-snapshot'
import { readActiveBrowserTabTree } from '@/lib/browser/tab-tree/browser-tab-tree-projection'
import { sameBrowserPageUrl } from '@/lib/browser/tab-tree/same-browser-page-url'
import {
  isStillCurrent,
  observePage,
  sameBrowserOrganizationPagePlacement,
  sameObservation,
  type BrowserTabOrganizationObservation
} from '@/lib/browser/tab-tree/organization/browser-tab-organization-observation'

export type BrowserCloseProof = {
  page: BrowserTabTreePage
  url: string
  createdAt: number
  observation: BrowserTabOrganizationObservation | null
}
function readBrowserPages(owner: TabNamingOwner, tab: Tab): BrowserTabTreePage[] {
  const state = useAppStore.getState()
  const pages = discoverBrowserTabTreeActionPages(
    readActiveBrowserTabTree(),
    owner,
    'workspace'
  ).filter((page) => page.workspaceId === tab.entityId)
  const live = state.browserPagesByWorkspace[tab.entityId] ?? []
  return pages.length === live.length &&
    live.every((model) => pages.some((page) => page.pageId === model.id))
    ? pages
    : []
}

export async function readInactiveBrowserCloseProof(
  owner: TabNamingOwner,
  tab: Tab,
  signal: AbortSignal
): Promise<BrowserCloseProof | null> {
  const pages = readBrowserPages(owner, tab)
  // Why: closing the wrapper discards every guest, and sampling the last one can
  // leave the first one's input guard stale. Keep multi-page wrappers for explicit close.
  if (pages.length !== 1) {
    return null
  }
  const [page] = pages
  const state = useAppStore.getState()
  const model = state.browserPagesByWorkspace[tab.entityId]?.[0]
  if (signal.aborted || !model || localCloseBlock(state, page)) {
    return null
  }
  const selection = { owner, scope: 'workspace' } as const
  const observation = await observePage(selection, page, signal)
  let proof: BrowserCloseProof
  if (observation === 'unloaded') {
    const snapshot = await readBrowserTabTreeActionSnapshot(page, signal, { review: true })
    if (!snapshot?.unloaded || snapshot.pinned !== false || snapshot.committedUrl !== model.url) {
      return null
    }
    proof = { page, url: model.url, createdAt: model.createdAt, observation: null }
  } else if (typeof observation !== 'string' && observation.canClose) {
    proof = { page, url: observation.committedUrl, createdAt: observation.createdAt, observation }
  } else {
    return null
  }
  const live = useAppStore.getState()
  const livePages = readBrowserPages(owner, tab)
  const record = live.browserPagesByWorkspace[tab.entityId]?.[0]
  return livePages.length === 1 &&
    record?.createdAt === proof.createdAt &&
    sameBrowserPageUrl(record.url, proof.url) &&
    !localCloseBlock(live, page) &&
    sameBrowserOrganizationPagePlacement(page, livePages[0]) &&
    (proof.observation
      ? isStillCurrent(selection, proof.observation)
      : !webviewRegistry.get(page.pageId))
    ? proof
    : null
}

export function sameInactiveBrowserProof(
  before: BrowserCloseProof,
  after: BrowserCloseProof
): boolean {
  return (
    sameBrowserOrganizationPagePlacement(before.page, after.page) &&
    before.url === after.url &&
    before.createdAt === after.createdAt &&
    (before.observation && after.observation
      ? sameObservation(before.observation, after.observation)
      : before.observation === after.observation)
  )
}
