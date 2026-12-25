import { ownWorkspaceValues, viewedWorkspaceEntries } from '../ownership/own-workspace-entries'
import { getTerminalTabOwnerWorktreeIds } from '@/store/terminals/ownership/terminal-tab-owner-index'
import { useAppStore } from '@/store'
import { readBrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-page-actions'
import { renameBrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-page-rename'
import { sameBrowserPageUrl } from '@/lib/browser/tab-tree/same-browser-page-url'
import {
  readBrowserTabTreeActionSnapshot,
  type BrowserTabTreeActionSnapshot
} from '@/lib/browser/tab-tree/browser-tab-tree-action-snapshot'
import type { BrowserTabTreeActionScope } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  TAB_NAMING_BATCH_SIZE,
  TAB_NAMING_SUGGEST_RPC,
  type TabNamingResult
} from '../../../../../shared/text-generation/tab-naming-contract'
import {
  discoverWorkspaceNamingCandidates,
  isCurrentTabNamingOwner,
  readTabNamingCandidates,
  type TabNamingCandidate,
  type TabNamingKind,
  type TabNamingOwner,
  type WorkspaceNamingCandidate
} from './workspace-tab-naming-candidates'
import { webTabNamingContext, workspaceNamingContext } from './workspace-tab-naming-context'
import { formatWebTabName, readGitHubTabSubject } from './github-web-tab-naming'

type SkipReason = 'changed' | 'no-context' | 'no-suggestion' | 'same-name' | 'model-failed'
type Evidence = { context: string | null; snapshot?: BrowserTabTreeActionSnapshot; changed?: true }
export type WorkspaceTabNamingSuggestion =
  | { candidate: TabNamingCandidate; reason: SkipReason; name?: undefined }
  | {
      candidate: TabNamingCandidate
      name: string
      snapshot?: BrowserTabTreeActionSnapshot
      reason?: undefined
    }

async function evidenceFor(candidate: TabNamingCandidate, signal: AbortSignal): Promise<Evidence> {
  if (candidate.kind !== 'web') {
    return { context: await workspaceNamingContext(candidate) }
  }
  const snapshot = await readBrowserTabTreeActionSnapshot(candidate.node, signal)
  const page = readBrowserTabTreePage(useAppStore.getState(), candidate.node)
  if (
    !snapshot ||
    !page ||
    !sameBrowserPageUrl(snapshot.committedUrl, candidate.page.url) ||
    page.createdAt !== candidate.page.createdAt ||
    page.customTitle !== candidate.page.customTitle ||
    page.title !== candidate.page.title
  ) {
    return { context: null, changed: true }
  }
  return { context: webTabNamingContext(candidate.page.title, snapshot), snapshot }
}

export async function generateWorkspaceTabNames(
  owner: TabNamingOwner,
  kinds: ReadonlySet<TabNamingKind>,
  scope: BrowserTabTreeActionScope,
  signal: AbortSignal,
  onProgress: (reviewed: number, total: number) => void
): Promise<WorkspaceTabNamingSuggestion[]> {
  const candidates = readTabNamingCandidates(owner, kinds, scope)
  const suggestions: WorkspaceTabNamingSuggestion[] = []
  onProgress(0, candidates.length)
  for (let offset = 0; offset < candidates.length; offset += TAB_NAMING_BATCH_SIZE) {
    if (signal.aborted || !isCurrentTabNamingOwner(owner)) {
      return []
    }
    const batch = candidates.slice(offset, offset + TAB_NAMING_BATCH_SIZE)
    const evidence = await Promise.all(batch.map((candidate) => evidenceFor(candidate, signal)))
    const sources = evidence.flatMap(({ context }, index) =>
      context ? [{ kind: batch[index].kind, context }] : []
    )
    if (signal.aborted || !isCurrentTabNamingOwner(owner)) {
      return []
    }
    const result = sources.length
      ? await callRuntimeRpc<TabNamingResult>(
          { kind: 'local' },
          TAB_NAMING_SUGGEST_RPC,
          { sources },
          { timeoutMs: 70_000, signal }
        ).catch((): TabNamingResult => ({ status: 'failed' }))
      : null
    let sourceIndex = 0
    batch.forEach((candidate, index) => {
      const input = evidence[index]
      if (!input.context) {
        suggestions.push({ candidate, reason: input.changed ? 'changed' : 'no-context' })
        return
      }
      if (result?.status !== 'ready') {
        suggestions.push({ candidate, reason: 'model-failed' })
        return
      }
      const suggestion = result.names[sourceIndex++]
      const name =
        suggestion && input.snapshot
          ? formatWebTabName(suggestion, readGitHubTabSubject(input.snapshot.committedUrl))
          : suggestion
      if (!name || name === candidate.title) {
        suggestions.push({ candidate, reason: name ? 'same-name' : 'no-suggestion' })
        return
      }
      suggestions.push({ candidate, name, snapshot: input.snapshot })
    })
    onProgress(suggestions.length, candidates.length)
  }
  return suggestions
}

function currentWorkspaceTab(
  owner: TabNamingOwner,
  candidate: WorkspaceNamingCandidate
): WorkspaceNamingCandidate | undefined {
  const state = useAppStore.getState()
  const current = discoverWorkspaceNamingCandidates(state, owner).find(
    (tab) => tab.key === candidate.key
  )
  if (
    !current ||
    current.kind !== candidate.kind ||
    current.title !== candidate.title ||
    current.tab.id !== candidate.tab.id ||
    current.tab.createdAt !== candidate.tab.createdAt ||
    current.tab.customLabel !== candidate.tab.customLabel ||
    current.activePtyId !== candidate.activePtyId ||
    current.terminal?.createdAt !== candidate.terminal?.createdAt ||
    current.terminal?.generation !== candidate.terminal?.generation ||
    current.terminal?.customTitle !== candidate.terminal?.customTitle
  ) {
    return undefined
  }
  // Renaming addresses a tab ID, so a twin in a teammate's view also makes the ID unsafe.
  if (current.tab.contentType === 'terminal') {
    const worktrees = [
      ...getTerminalTabOwnerWorktreeIds(state.tabsByWorktree, current.tab.entityId)
    ]
    const ids = state.tabsByWorktree[owner.worktreeId]
    return worktrees.length === 1 &&
      ids?.filter((tab) => tab.id === current.tab.entityId).length === 1
      ? current
      : undefined
  }
  const matchesTab = (tab: WorkspaceNamingCandidate['tab']) => tab.id === current.tab.id
  const duplicateView = viewedWorkspaceEntries(state.unifiedTabsByWorktree).some(([, tabs]) =>
    tabs.some(matchesTab)
  )
  const matches = ownWorkspaceValues(state.unifiedTabsByWorktree).flat().filter(matchesTab)
  return !duplicateView && matches.length === 1 ? current : undefined
}

export async function applyWorkspaceTabName(
  owner: TabNamingOwner,
  scope: BrowserTabTreeActionScope,
  suggestion: WorkspaceTabNamingSuggestion,
  signal: AbortSignal
): Promise<boolean> {
  const { candidate, name } = suggestion
  const canApply = () => !signal.aborted && isCurrentTabNamingOwner(owner)
  if (!name || !canApply()) {
    return false
  }
  if (candidate.kind !== 'web') {
    const current = currentWorkspaceTab(owner, candidate)
    if (!current) {
      return false
    }
    const tabId =
      current.tab.contentType === 'agent-session' ? current.tab.id : current.tab.entityId
    useAppStore.getState().setTabCustomTitle(tabId, name)
    return true
  }
  const snapshot = await readBrowserTabTreeActionSnapshot(candidate.node, signal)
  const previous = suggestion.snapshot
  if (
    !snapshot ||
    !previous ||
    snapshot.committedUrl !== previous.committedUrl ||
    snapshot.documentRevision !== previous.documentRevision ||
    snapshot.partitionId !== previous.partitionId ||
    snapshot.unloaded !== previous.unloaded ||
    !readTabNamingCandidates(owner, new Set(['web']), scope).some(
      (item) => item.key === candidate.key
    )
  ) {
    return false
  }
  if (
    snapshot.documentRevision === null &&
    readBrowserTabTreePage(useAppStore.getState(), candidate.node) !== candidate.page
  ) {
    return false
  }
  return renameBrowserTabTreePage(candidate.node, candidate.page, name, canApply)
}
