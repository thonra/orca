import { afterPendingEntityTabs } from '@/runtime/workspace-layout/intents/layout-owner-pending-tabs'
import { localCloseBlock, type SkipReason } from './browser-tab-organization-protection'
import { useAppStore } from '@/store'
import {
  browserTabTreeActionPageKey,
  discoverBrowserTabTreeActionPages
} from '../browser-tab-tree-action-scope'
import { useBrowserTabTreeStore } from '../browser-tab-tree-preferences'
import { readBrowserTabTreeActionSnapshot } from '../browser-tab-tree-action-snapshot'
import { sameBrowserPageUrl } from '../same-browser-page-url'
import { createBrowserTabTreeGroupForOwner } from '../browser-tab-tree-group-create'
import { closeWorkspaceBrowserTab } from '../../workspace/workspace-browser-tab-close'
import {
  browserTabDuplicateReason,
  planBrowserTabOrganization,
  type BrowserTabOrganizationCandidate,
  type BrowserTabOrganizationOperation,
  type BrowserTabOrganizationPlan
} from './browser-tab-organization-plan'
import {
  currentTree,
  isStillCurrent,
  observePage,
  sameDocument,
  sameObservation,
  type BrowserTabOrganizationObservation,
  type BrowserTabOrganizationScope
} from './browser-tab-organization-observation'
import type { ClosedOrganizationPage } from './browser-tab-organization-recovery'

export type PageExclusion = {
  page: BrowserTabOrganizationCandidate['page']
  action: BrowserTabOrganizationOperation | 'below'
  reason: SkipReason | 'noMatch'
}

export function reviewOrder(pages: PageExclusion['page'][]): ReadonlyMap<string, number> {
  return new Map(pages.map((page, index) => [browserTabTreeActionPageKey(page), index + 1]))
}

export type BrowserTabOrganizationPreview = BrowserTabOrganizationPlan & {
  selection: BrowserTabOrganizationScope
  exclusions: PageExclusion[]
  order: ReadonlyMap<string, number>
  observed: ReadonlyMap<string, BrowserTabOrganizationObservation>
}

export async function previewBrowserTabOrganization(
  selection: BrowserTabOrganizationScope,
  operations: ReadonlySet<BrowserTabOrganizationOperation>,
  signal: AbortSignal,
  loadProgress?: (phase: 'loading' | 'reading', checked: number, total: number) => void
): Promise<BrowserTabOrganizationPreview | null> {
  const tree = currentTree(selection)
  if (!tree) {
    return null
  }
  const pages = discoverBrowserTabTreeActionPages(tree, selection.owner, selection.scope)
  if (loadProgress) {
    loadProgress('loading', 0, pages.length)
    // Complete the load pass first so new guests can publish their input protection before review.
    for (let i = 0; i < pages.length && !signal.aborted && currentTree(selection); i += 4) {
      const batch = pages.slice(i, i + 4)
      await Promise.all(
        batch.map((page) =>
          readBrowserTabTreeActionSnapshot(page, signal, { review: true, loadUnloaded: true })
        )
      )
      if (!signal.aborted) {
        loadProgress('loading', i + batch.length, pages.length)
      }
    }
  }
  const candidates: BrowserTabOrganizationObservation[] = []
  const exclusions: PageExclusion[] = []
  // Sampling in small batches avoids attaching a debugger to every browser guest at once.
  loadProgress?.('reading', 0, pages.length)
  for (let i = 0; i < pages.length && !signal.aborted && currentTree(selection); i += 4) {
    const batch = await Promise.all(
      pages.slice(i, i + 4).map((page) => observePage(selection, page, signal, true))
    )
    if (!signal.aborted) {
      loadProgress?.('reading', i + batch.length, pages.length)
    }
    batch.forEach((entry, index) => {
      if (typeof entry === 'string') {
        for (const action of operations) {
          exclusions.push({ page: pages[i + index], action, reason: entry })
        }
      } else {
        candidates.push(entry)
      }
    })
  }
  if (signal.aborted || !currentTree(selection)) {
    return null
  }
  const plan = planBrowserTabOrganization(candidates, operations)
  const closing = new Set(plan.closes.map(({ candidate }) => candidate))
  const keepers = new Set(plan.closes.map(({ keep }) => keep))
  const grouped = new Set(plan.groups.flatMap(({ members }) => members))
  for (const candidate of candidates) {
    if (closing.has(candidate)) {
      continue
    }
    const { page, groupBlock, closeBlock, duplicateBlock, textComplete } = candidate
    const duplicateSkip = plan.sameUrl.has(candidate) ? duplicateBlock : undefined
    if (operations.has('duplicates') && (duplicateSkip || !keepers.has(candidate))) {
      exclusions.push({ page, action: 'duplicates', reason: duplicateSkip ?? 'noMatch' })
    }
    if (operations.has('obsolete')) {
      exclusions.push({
        page,
        action: 'obsolete',
        reason: closeBlock ?? (textComplete ? 'noMatch' : 'partial')
      })
    }
    if (operations.has('topics') && !grouped.has(candidate)) {
      exclusions.push({ page, action: 'topics', reason: groupBlock ?? 'noMatch' })
    }
  }
  return {
    ...plan,
    selection,
    exclusions,
    order: reviewOrder(pages),
    observed: new Map(
      candidates.map((candidate) => [browserTabTreeActionPageKey(candidate.page), candidate])
    )
  }
}

async function closeReviewedPage(
  selection: BrowserTabOrganizationScope,
  verified: BrowserTabOrganizationObservation
): Promise<ClosedOrganizationPage | null> {
  return isStillCurrent(selection, verified)
    ? closeBrowserOrganizationPage(verified.page, verified.committedUrl)
    : null
}

export async function closeBrowserOrganizationPage(
  page: BrowserTabOrganizationObservation['page'],
  committedUrl: string
): Promise<ClosedOrganizationPage | null> {
  const state = useAppStore.getState()
  if (localCloseBlock(state, page)) {
    return null
  }
  const position = useBrowserTabTreeStore.getState().positions[page.pageId]
  const pages = state.browserPagesByWorkspace[page.workspaceId]
  const item = pages?.find((entry) => entry.id === page.pageId)
  if (
    !item ||
    !sameBrowserPageUrl(item.url, committedUrl) ||
    pages.some((entry) => entry.worktreeId !== page.worktreeId)
  ) {
    return null
  }
  try {
    if (pages.length > 1) {
      state.closeBrowserPage(page.pageId)
    } else {
      const tab = state.unifiedTabsByWorktree[page.worktreeId]?.find(
        (entry) => entry.contentType === 'browser' && entry.entityId === page.workspaceId
      )
      closeWorkspaceBrowserTab(page.worktreeId, page.workspaceId, tab?.id)
    }
  } catch {
    // Some close paths can throw after removing the page. Keep the receipt if it is already closed.
  }
  await new Promise<void>((resolve) =>
    afterPendingEntityTabs(page.worktreeId, page.workspaceId, resolve)
  )
  const current = useAppStore.getState()
  return current.browserPagesByWorkspace[page.workspaceId]?.some(
    (entry) => entry.id === page.pageId
  )
    ? null
    : {
        page,
        committedUrl,
        title: item.title,
        position
      }
}

export async function applyBrowserTabOrganization(
  plan: BrowserTabOrganizationPreview,
  signal: AbortSignal
): Promise<{ closed: ClosedOrganizationPage[]; grouped: number; skipped: PageExclusion[] }> {
  const closed: ClosedOrganizationPage[] = []
  const skipped: PageExclusion[] = []
  let grouped = 0
  async function refresh(
    candidate: BrowserTabOrganizationCandidate,
    operation: 'close' | 'group' | 'keep',
    sameUrl = false
  ): Promise<BrowserTabOrganizationObservation | SkipReason> {
    const before = plan.observed.get(browserTabTreeActionPageKey(candidate.page))
    const after = await observePage(plan.selection, candidate.page, signal, true).catch(
      () => 'unavailable' as const
    )
    if (typeof after === 'string') {
      return after
    }
    if (operation === 'close' && !(sameUrl ? after.canCloseDuplicate : after.canClose)) {
      return (sameUrl ? after.duplicateBlock : after.closeBlock) ?? 'changed'
    }
    if (operation === 'group' && !after.canGroup) {
      return after.groupBlock ?? 'changed'
    }
    // Fields that changed after someone chose the page need another look.
    const unseenChange =
      operation === 'close' && after.caution === 'fields' && before?.caution !== 'fields'
    const unchanged =
      before &&
      (sameUrl ? sameDocument(before, after) && !unseenChange : sameObservation(before, after))
    return unchanged ? after : 'changed'
  }
  for (const action of plan.closes) {
    if (signal.aborted) {
      break
    }
    const sameUrl = action.reason === 'same-url'
    const keep = action.keep ? await refresh(action.keep, 'keep', sameUrl) : undefined
    const candidate = await refresh(action.candidate, 'close', sameUrl)
    const operation = action.keep ? 'duplicates' : 'obsolete'
    if (typeof candidate === 'string') {
      skipped.push({
        page: action.candidate.page,
        action: operation,
        reason: candidate
      })
      continue
    }
    const approved = action.keep
      ? keep &&
        typeof keep !== 'string' &&
        isStillCurrent(plan.selection, keep) &&
        browserTabDuplicateReason(candidate, keep) === action.reason
      : candidate.obsoleteReason === action.reason
    const receipt = approved && (await closeReviewedPage(plan.selection, candidate))
    if (receipt) {
      closed.push(receipt)
    } else {
      skipped.push({
        page: candidate.page,
        action: operation,
        reason: approved ? 'failed' : 'changed'
      })
    }
  }
  for (const group of plan.groups) {
    if (signal.aborted) {
      break
    }
    const verified = await Promise.all(group.members.map((member) => refresh(member, 'group')))
    const approved = verified.every(
      (candidate) => typeof candidate !== 'string' && isStillCurrent(plan.selection, candidate)
    )
    if (
      approved &&
      createBrowserTabTreeGroupForOwner(
        group.title,
        group.members[0].page,
        group.members.map(({ page }) => page.pageId)
      )
    ) {
      grouped += group.members.length
    } else {
      verified.forEach((entry, index) =>
        skipped.push({
          page: group.members[index].page,
          action: 'topics',
          reason: typeof entry === 'string' ? entry : approved ? 'failed' : 'changed'
        })
      )
    }
  }
  return { closed, grouped, skipped }
}
