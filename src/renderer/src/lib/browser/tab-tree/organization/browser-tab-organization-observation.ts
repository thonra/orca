import {
  cachedBrowserGuestMetadata,
  readBrowserGuestId
} from '@/components/browser-pane/host-guest/metadata/browser-guest-metadata-cache'
import { webviewRegistry } from '@/components/browser-pane/host-guest/webview-registry'
import { getBrowserPageRemoteOwnerEnvironmentId } from '@/runtime/browser/ownership/remote-browser-tab-ownership'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../../../../shared/workspace-layout/layout-owner-switch'
import type { BrowserGuestOrganizationEvidence } from '../../../../../../shared/browser/guest-lifecycle/browser-guest-organization'
import type { BrowserTabTreeActionScope } from '../browser-tab-tree-action-scope'
import { readBrowserTabTreeActionSnapshot } from '../browser-tab-tree-action-snapshot'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreeNode,
  type BrowserTabTreePage,
  type BrowserTabTreePinTarget
} from '../browser-tab-tree-model'
import { readBrowserTabTreePage } from '../browser-tab-tree-page-actions'
import { useBrowserTabTreeStore } from '../browser-tab-tree-preferences'
import { readActiveBrowserTabTree, workspacePinTarget } from '../browser-tab-tree-projection'
import { canRestoreBrowserOrganizationPage } from './browser-tab-organization-recovery'
import type {
  BrowserTabObsoleteReason,
  BrowserTabOrganizationCandidate
} from './browser-tab-organization-plan'

export type BrowserTabOrganizationScope = {
  owner: BrowserTabTreePinTarget
  scope: BrowserTabTreeActionScope
}
export type BrowserTabOrganizationObservation = BrowserTabOrganizationCandidate & {
  createdAt: number
  preferences: Pick<
    ReturnType<typeof useBrowserTabTreeStore.getState>,
    'positions' | 'pinnedByWorkspace'
  >
  guest?: { id: number; navigationRevision: number }
}

export function currentTree({
  owner
}: BrowserTabOrganizationScope): readonly BrowserTabTreeNode[] | null {
  const state = useAppStore.getState()
  const active = state.activeWorktreeId
    ? state.getKnownWorktreeById(
        state.activeWorktreeId,
        state.activeWorkspaceExecutionHostId ?? undefined
      )
    : undefined
  return active && sameBrowserTabTreeOwner(workspacePinTarget(active), owner)
    ? readActiveBrowserTabTree()
    : null
}

export function sameBrowserOrganizationPagePlacement(
  a: BrowserTabTreePage,
  b: BrowserTabTreePage
): boolean {
  return (
    a.pageId === b.pageId &&
    a.workspaceId === b.workspaceId &&
    sameBrowserTabTreeOwner(a, b) &&
    a.sessionPartition === b.sessionPartition &&
    a.sessionProfileId === b.sessionProfileId &&
    a.browserRuntimeEnvironmentId === b.browserRuntimeEnvironmentId
  )
}

function findNode(
  nodes: readonly BrowserTabTreeNode[],
  page: BrowserTabTreePage
): (BrowserTabTreePage & { children: readonly BrowserTabTreeNode[] }) | undefined {
  for (const node of nodes) {
    if (node.kind !== 'group' && sameBrowserOrganizationPagePlacement(node, page)) {
      return node
    }
    const child = findNode(node.children, page)
    if (child) {
      return child
    }
  }
  return undefined
}

function obsoleteReason(
  evidence: BrowserGuestOrganizationEvidence,
  text: string | null
): BrowserTabObsoleteReason | null {
  if (evidence.emptyRedirect && !text) {
    return 'empty-redirect'
  }
  if (!evidence.gone || !text || text.length > 400) {
    return null
  }
  const url = new URL(evidence.url)
  if (url.username || url.password) {
    return null
  }
  const expired =
    /^(?:(?:the |this |your )?(?:sign[ -]in |login |verification |invitation |authentication )?(?:link|session|request|redirect) (?:has )?expired)[.!\s]/iu
  return expired.test(`${text} `) ? 'expired-interstitial' : null
}

export function validLocalClose(state: AppState, page: BrowserTabTreePage): boolean {
  const model = readBrowserTabTreePage(state, page)
  const wrapper = state.unifiedTabsByWorktree[page.worktreeId]?.find(
    (tab) => tab.entityId === page.workspaceId && tab.contentType === 'browser'
  )
  return Boolean(
    model &&
    !ORCA_LAYOUT_OWNER_IS_MAIN &&
    !getBrowserPageRemoteOwnerEnvironmentId(state, model) &&
    !model.remoteBrowserPageClientHosted &&
    !state.browserAnnotationsByPageId[page.pageId]?.length &&
    !state.browserCertificateFailuresByPageId[page.pageId] &&
    wrapper &&
    !wrapper.isPinned &&
    canRestoreBrowserOrganizationPage(state, page)
  )
}

export async function observePage(
  selection: BrowserTabOrganizationScope,
  page: BrowserTabTreePage,
  signal: AbortSignal
): Promise<BrowserTabOrganizationObservation | 'unloaded' | null> {
  const before = useAppStore.getState()
  const model = readBrowserTabTreePage(before, page)
  if (!model || model.loading || model.loadError || signal.aborted) {
    return null
  }
  const { positions, pinnedByWorkspace } = useBrowserTabTreeStore.getState()
  const snapshot = await readBrowserTabTreeActionSnapshot(page, signal)
  if (snapshot?.unloaded) {
    return 'unloaded'
  }
  if (!snapshot?.documentRevision || !snapshot.partitionId || signal.aborted) {
    return null
  }
  const guest = webviewRegistry.get(page.pageId)
  const guestId = guest ? readBrowserGuestId(guest) : null
  const evidence =
    guestId !== null &&
    !getBrowserPageRemoteOwnerEnvironmentId(before, model) &&
    !model.remoteBrowserPageClientHosted
      ? await window.api.browser
          .getGuestOrganizationEvidence?.({
            browserPageId: page.pageId,
            worktreeId: page.worktreeId,
            webContentsId: guestId
          })
          .catch(() => undefined)
      : undefined
  const state = useAppStore.getState()
  const tree = currentTree(selection)
  const node = tree && findNode(tree, page)
  const live = readBrowserTabTreePage(state, page)
  const preferences = useBrowserTabTreeStore.getState()
  if (
    signal.aborted ||
    !node ||
    !live ||
    positions !== preferences.positions ||
    pinnedByWorkspace !== preferences.pinnedByWorkspace ||
    live.createdAt !== model.createdAt ||
    live.loading ||
    live.loadError ||
    live.url !== snapshot.committedUrl
  ) {
    return null
  }
  const canReorganize =
    node.children.length === 0 &&
    snapshot.pinned === false &&
    !state.browserAnnotationsByPageId[page.pageId]?.length &&
    !state.unifiedTabsByWorktree[page.worktreeId]?.some(
      (tab) => tab.contentType === 'browser' && tab.entityId === page.workspaceId && tab.isPinned
    )
  const position = positions[page.pageId]
  const positionParent = position?.parentId ?? position?.parentPageId
  const textComplete = snapshot.textCompleteness === 'complete'
  return {
    page: node,
    committedUrl: snapshot.committedUrl,
    documentRevision: snapshot.documentRevision,
    createdAt: model.createdAt,
    preferences: { positions, pinnedByWorkspace },
    partitionId: snapshot.partitionId,
    text: snapshot.text,
    textComplete,
    navigationFingerprint: snapshot.navigationFingerprint,
    canClose:
      canReorganize &&
      snapshot.inputState === 'clear' &&
      evidence?.inputSafe === true &&
      guestId !== null &&
      evidence.url === snapshot.committedUrl &&
      validLocalClose(state, page),
    // Grouping only changes tree positions and does not discard the live page.
    canGroup: canReorganize && snapshot.inputState !== 'present' && !positionParent,
    obsoleteReason:
      textComplete && evidence?.url === snapshot.committedUrl
        ? obsoleteReason(evidence, snapshot.text)
        : null,
    ...(guestId !== null && evidence
      ? { guest: { id: guestId, navigationRevision: evidence.navigationRevision } }
      : {})
  }
}

export function sameObservation(
  before: BrowserTabOrganizationObservation,
  after: BrowserTabOrganizationObservation
): boolean {
  return (
    before.createdAt === after.createdAt &&
    before.preferences.positions[before.page.pageId] ===
      after.preferences.positions[after.page.pageId] &&
    before.documentRevision === after.documentRevision &&
    before.partitionId === after.partitionId &&
    before.committedUrl === after.committedUrl &&
    before.text === after.text &&
    before.textComplete === after.textComplete &&
    before.navigationFingerprint === after.navigationFingerprint &&
    before.guest?.id === after.guest?.id &&
    before.guest?.navigationRevision === after.guest?.navigationRevision
  )
}

export function isStillCurrent(
  selection: BrowserTabOrganizationScope,
  observation: BrowserTabOrganizationObservation
): boolean {
  const { page, guest, committedUrl } = observation
  const tree = currentTree(selection)
  const preferences = useBrowserTabTreeStore.getState()
  if (
    !tree ||
    !findNode(tree, page) ||
    observation.preferences.positions !== preferences.positions ||
    observation.preferences.pinnedByWorkspace !== preferences.pinnedByWorkspace
  ) {
    return false
  }
  const model = readBrowserTabTreePage(useAppStore.getState(), page)
  if (
    !model ||
    model.loading ||
    model.url !== committedUrl ||
    model.createdAt !== observation.createdAt
  ) {
    return false
  }
  if (!guest) {
    return true
  }
  const view = webviewRegistry.get(page.pageId)
  try {
    const metadata = view && cachedBrowserGuestMetadata(view)
    return Boolean(
      view &&
      readBrowserGuestId(view) === guest.id &&
      view.getURL() === committedUrl &&
      !view.isLoadingMainFrame() &&
      (!metadata || (!metadata.loading && metadata.navigationRevision === guest.navigationRevision))
    )
  } catch {
    return false
  }
}
