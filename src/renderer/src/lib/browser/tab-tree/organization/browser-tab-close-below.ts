import { useAppStore } from '@/store'
import { browserTabTreeActionPageKey } from '../browser-tab-tree-action-scope'
import { readBrowserTabTreeActionSnapshot } from '../browser-tab-tree-action-snapshot'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreeNode,
  type BrowserTabTreePage,
  type BrowserTabTreePinTarget
} from '../browser-tab-tree-model'
import { readBrowserTabTreePage } from '../browser-tab-tree-page-actions'
import { readActiveBrowserTabTreeContext, workspacePinTarget } from '../browser-tab-tree-projection'
import { closeBrowserOrganizationPage } from './browser-tab-organization'
import {
  isStillCurrent,
  observePage,
  sameBrowserOrganizationPagePlacement,
  sameObservation,
  validLocalClose,
  type BrowserTabOrganizationObservation
} from './browser-tab-organization-observation'
import type { ClosedOrganizationPage } from './browser-tab-organization-recovery'

type CloseBelowTarget = {
  anchor: BrowserTabTreePage
  treeScope?: BrowserTabTreePinTarget | null
}

type ReviewedPage = {
  page: BrowserTabTreePage
  createdAt: number
  url: string
  observation: BrowserTabOrganizationObservation | null
}

export type BrowserTabCloseBelowPreview = {
  target: CloseBelowTarget
  owner: BrowserTabTreePinTarget
  pages: ReviewedPage[]
  skipped: number
}

export function browserTabsBelow(
  nodes: readonly BrowserTabTreeNode[],
  anchor: BrowserTabTreePage
): BrowserTabTreePage[] | null {
  const anchorKey = browserTabTreeActionPageKey(anchor)
  const index = nodes.findIndex(
    (node) => node.kind !== 'group' && browserTabTreeActionPageKey(node) === anchorKey
  )
  if (index !== -1) {
    return nodes
      .slice(index + 1)
      .flatMap((node) =>
        node.kind !== 'group' && node.children.length === 0 && sameBrowserTabTreeOwner(node, anchor)
          ? [node]
          : []
      )
  }
  for (const node of nodes) {
    const below = browserTabsBelow(node.children, anchor)
    if (below) {
      return below
    }
  }
  return null
}

export function hasBrowserTabsBelow(target: CloseBelowTarget): boolean {
  const { nodes } = readActiveBrowserTabTreeContext(target.treeScope)
  return Boolean(browserTabsBelow(nodes, target.anchor)?.length)
}

async function reviewPage(
  owner: BrowserTabTreePinTarget,
  page: BrowserTabTreePage,
  signal: AbortSignal
): Promise<ReviewedPage | null> {
  const state = useAppStore.getState()
  const model = readBrowserTabTreePage(state, page)
  if (!model || !validLocalClose(state, page) || signal.aborted) {
    return null
  }
  const selection = { owner, scope: 'tree' } as const
  const observation = await observePage(selection, page, signal).catch(() => null)
  if (observation === 'unloaded') {
    const snapshot = await readBrowserTabTreeActionSnapshot(page, signal)
    if (snapshot?.unloaded && snapshot.pinned === false && snapshot.committedUrl === model.url) {
      return { page, createdAt: model.createdAt, url: model.url, observation: null }
    }
  } else if (observation?.canClose && isStillCurrent(selection, observation)) {
    return { page, createdAt: observation.createdAt, url: observation.committedUrl, observation }
  }
  return null
}

export async function previewBrowserTabCloseBelow(
  target: CloseBelowTarget,
  signal: AbortSignal
): Promise<BrowserTabCloseBelowPreview | null> {
  const tree = readActiveBrowserTabTreeContext(target.treeScope)
  const pages = browserTabsBelow(tree.nodes, target.anchor)
  if (!tree.owner || !pages) {
    return null
  }
  const owner = workspacePinTarget(tree.owner)
  const reviewed: ReviewedPage[] = []
  for (let i = 0; i < pages.length && !signal.aborted; i += 4) {
    const batch = await Promise.all(
      pages.slice(i, i + 4).map((page) => reviewPage(owner, page, signal))
    )
    for (const page of batch) {
      if (page) {
        reviewed.push(page)
      }
    }
  }
  return signal.aborted
    ? null
    : { target, owner, pages: reviewed, skipped: pages.length - reviewed.length }
}

export async function applyBrowserTabCloseBelow(
  preview: BrowserTabCloseBelowPreview,
  signal: AbortSignal
): Promise<ClosedOrganizationPage[]> {
  const closed: ClosedOrganizationPage[] = []
  const { target, owner } = preview
  for (const before of preview.pages) {
    if (signal.aborted) {
      break
    }
    const after = await reviewPage(owner, before.page, signal)
    if (
      !after ||
      signal.aborted ||
      after.createdAt !== before.createdAt ||
      after.url !== before.url
    ) {
      continue
    }
    if (
      before.observation && after.observation
        ? !sameObservation(before.observation, after.observation)
        : before.observation !== after.observation
    ) {
      continue
    }
    const tree = readActiveBrowserTabTreeContext(target.treeScope)
    const below = browserTabsBelow(tree.nodes, target.anchor)
    if (
      !tree.owner ||
      !sameBrowserTabTreeOwner(workspacePinTarget(tree.owner), owner) ||
      !below?.some((page) => sameBrowserOrganizationPagePlacement(page, before.page))
    ) {
      continue
    }
    const record = closeBrowserOrganizationPage(after.page, after.url)
    if (record) {
      closed.push(record)
    }
  }
  return closed
}
