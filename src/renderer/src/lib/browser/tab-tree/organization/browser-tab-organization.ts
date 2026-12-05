import { useAppStore } from '@/store'
import {
  browserTabTreeActionPageKey,
  discoverBrowserTabTreeActionPages
} from '../browser-tab-tree-action-scope'
import { useBrowserTabTreeStore } from '../browser-tab-tree-preferences'
import { readBrowserTabTreeActionSnapshot } from '../browser-tab-tree-action-snapshot'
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
  sameObservation,
  validLocalClose,
  type BrowserTabOrganizationObservation,
  type BrowserTabOrganizationScope
} from './browser-tab-organization-observation'
import type { ClosedOrganizationPage } from './browser-tab-organization-recovery'

export type BrowserTabOrganizationPreview = BrowserTabOrganizationPlan & {
  selection: BrowserTabOrganizationScope
  unloaded: number
  unavailable: number
  protectedPages: number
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
      await Promise.all(batch.map((page) => readBrowserTabTreeActionSnapshot(page, signal, true)))
      if (!signal.aborted) {
        loadProgress('loading', i + batch.length, pages.length)
      }
    }
  }
  const candidates: BrowserTabOrganizationObservation[] = []
  let unloaded = 0
  // Sampling in small batches avoids attaching a debugger to every browser guest at once.
  loadProgress?.('reading', 0, pages.length)
  for (let i = 0; i < pages.length && !signal.aborted && currentTree(selection); i += 4) {
    const batch = await Promise.all(
      pages.slice(i, i + 4).map((page) => observePage(selection, page, signal))
    )
    if (!signal.aborted) {
      loadProgress?.('reading', i + batch.length, pages.length)
    }
    for (const entry of batch) {
      if (entry === 'unloaded') {
        unloaded += 1
      } else if (entry) {
        candidates.push(entry)
      }
    }
  }
  if (signal.aborted || !currentTree(selection)) {
    return null
  }
  const plan = planBrowserTabOrganization(candidates, operations)
  const closingSelected = operations.has('duplicates') || operations.has('obsolete')
  const groupingSelected = operations.has('topics')
  return {
    ...plan,
    selection,
    unloaded,
    unavailable: pages.length - candidates.length - unloaded,
    protectedPages: candidates.filter(
      (candidate) =>
        !(closingSelected && candidate.canClose) && !(groupingSelected && candidate.canGroup)
    ).length,
    observed: new Map(
      candidates.map((candidate) => [browserTabTreeActionPageKey(candidate.page), candidate])
    )
  }
}

function closeReviewedPage(
  selection: BrowserTabOrganizationScope,
  verified: BrowserTabOrganizationObservation
): ClosedOrganizationPage | null {
  return isStillCurrent(selection, verified)
    ? closeBrowserOrganizationPage(verified.page, verified.committedUrl)
    : null
}

export function closeBrowserOrganizationPage(
  page: BrowserTabOrganizationObservation['page'],
  committedUrl: string
): ClosedOrganizationPage | null {
  const state = useAppStore.getState()
  if (!validLocalClose(state, page)) {
    return null
  }
  const pages = state.browserPagesByWorkspace[page.workspaceId]
  const item = pages?.find((entry) => entry.id === page.pageId)
  if (
    !item ||
    item.url !== committedUrl ||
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
  const current = useAppStore.getState()
  return current.browserPagesByWorkspace[page.workspaceId]?.some(
    (entry) => entry.id === page.pageId
  )
    ? null
    : {
        page,
        committedUrl,
        title: item.title,
        position: useBrowserTabTreeStore.getState().positions[page.pageId]
      }
}

export async function applyBrowserTabOrganization(
  plan: BrowserTabOrganizationPreview,
  signal: AbortSignal
): Promise<{ closed: ClosedOrganizationPage[]; grouped: number; skipped: number }> {
  const closed: ClosedOrganizationPage[] = []
  let grouped = 0
  async function refresh(
    candidate: BrowserTabOrganizationCandidate
  ): Promise<BrowserTabOrganizationObservation | null> {
    const before = plan.observed.get(browserTabTreeActionPageKey(candidate.page))
    const after = await observePage(plan.selection, candidate.page, signal).catch(() => null)
    return before && after && after !== 'unloaded' && sameObservation(before, after) ? after : null
  }
  for (const action of plan.closes) {
    if (signal.aborted) {
      break
    }
    const keep = action.keep ? await refresh(action.keep) : undefined
    const candidate = await refresh(action.candidate)
    if (!candidate?.canClose) {
      continue
    }
    const approved = action.keep
      ? keep &&
        isStillCurrent(plan.selection, keep) &&
        browserTabDuplicateReason(candidate, keep) === action.reason
      : candidate.obsoleteReason === action.reason
    if (approved) {
      const receipt = closeReviewedPage(plan.selection, candidate)
      if (receipt) {
        closed.push(receipt)
      }
    }
  }
  for (const group of plan.groups) {
    if (signal.aborted) {
      break
    }
    const verified = await Promise.all(group.members.map(refresh))
    if (
      verified.every(
        (candidate) => candidate?.canGroup && isStillCurrent(plan.selection, candidate)
      )
    ) {
      if (
        createBrowserTabTreeGroupForOwner(
          group.title,
          group.members[0].page,
          group.members.map(({ page }) => page.pageId)
        )
      ) {
        grouped += group.members.length
      }
    }
  }
  const intended =
    plan.closes.length + plan.groups.reduce((sum, group) => sum + group.members.length, 0)
  return { closed, grouped, skipped: intended - closed.length - grouped }
}
