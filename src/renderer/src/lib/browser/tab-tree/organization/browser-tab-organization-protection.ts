import { getBrowserPageRemoteOwnerEnvironmentId } from '@/runtime/browser/ownership/remote-browser-tab-ownership'
import type { AppState } from '@/store/types'
import { readBrowserTabTreePage } from '../browser-tab-tree-page-actions'
import { canRestoreBrowserOrganizationPage } from './browser-tab-organization-recovery'
import type {
  BrowserGuestOrganizationEvidence,
  GuestCloseBlock
} from '../../../../../../shared/browser/guest-lifecycle/browser-guest-organization'
import type { BrowserTabTreePage } from '../browser-tab-tree-model'
import type { BrowserTabTreeActionSnapshot } from '../browser-tab-tree-action-snapshot'

export type SkipReason =
  | GuestCloseBlock
  | 'unloaded'
  | 'permission'
  | 'load'
  | 'unavailable'
  | 'changed'
  | 'ownership'
  | 'pinned'
  | 'notes'
  | 'parent'
  | 'grouped'
  | 'controls'
  | 'partial'
  | 'empty'
  | 'failed'
  | 'input'

/** Why someone should look at a duplicate before choosing to close it. */
export type DuplicateCaution = 'fields' | 'unknown' | 'protected' | 'unloaded'

export function localCloseBlock(state: AppState, page: BrowserTabTreePage): SkipReason | undefined {
  const model = readBrowserTabTreePage(state, page)
  const wrapper = state.unifiedTabsByWorktree[page.worktreeId]?.find(
    (tab) => tab.entityId === page.workspaceId && tab.contentType === 'browser'
  )
  if (wrapper?.isPinned) {
    return 'pinned'
  }
  if (
    !model ||
    !wrapper ||
    getBrowserPageRemoteOwnerEnvironmentId(state, model) ||
    model.remoteBrowserPageClientHosted ||
    !canRestoreBrowserOrganizationPage(state, page)
  ) {
    return 'ownership'
  }
  if (state.browserAnnotationsByPageId[page.pageId]?.length) {
    return 'notes'
  }
  if (state.browserCertificateFailuresByPageId[page.pageId]) {
    return 'load'
  }
  return undefined
}

/** Someone chooses each duplicate to close, so only a known loss blocks it. The rest is a caution. */
export function duplicateReview(
  state: AppState,
  page: BrowserTabTreePage,
  snapshot: BrowserTabTreeActionSnapshot,
  guest: BrowserGuestOrganizationEvidence | undefined,
  hasChildren: boolean
): { duplicateBlock?: SkipReason; caution?: DuplicateCaution } {
  const local = localCloseBlock(state, page)
  if (snapshot.pinned !== false || local === 'pinned') {
    return { duplicateBlock: snapshot.pinned === null ? 'ownership' : 'pinned' }
  }
  if (hasChildren) {
    return { duplicateBlock: 'parent' }
  }
  if (local) {
    return { duplicateBlock: local }
  }
  if (snapshot.unloaded) {
    return { caution: 'unloaded' }
  }
  if (!guest) {
    return { duplicateBlock: 'guest' }
  }
  if (guest.userInput === 'detected') {
    return { duplicateBlock: 'input' }
  }
  if (guest.submitted) {
    return { duplicateBlock: 'post' }
  }
  if (snapshot.inputState === 'present' || guest.closeBlock === 'edits') {
    return { caution: 'fields' }
  }
  if (guest.userInput === 'unknown' || guest.closeBlock === 'guest') {
    return { caution: 'unknown' }
  }
  return { caution: guest.closeBlock === 'protected' ? 'protected' : undefined }
}

export function organizationBlocks(
  state: AppState,
  page: BrowserTabTreePage,
  snapshot: BrowserTabTreeActionSnapshot,
  guest: BrowserGuestOrganizationEvidence | undefined,
  hasChildren: boolean,
  nested: boolean
): { closeBlock?: SkipReason; groupBlock?: SkipReason } {
  const both = (reason: SkipReason) => ({ closeBlock: reason, groupBlock: reason })
  const local = localCloseBlock(state, page)
  if (snapshot.pinned === true || local === 'pinned') {
    return both('pinned')
  }
  if (snapshot.pinned !== false) {
    return both('ownership')
  }
  if (hasChildren) {
    return both('parent')
  }
  if (snapshot.unloaded) {
    return both('unloaded')
  }
  if (state.browserAnnotationsByPageId[page.pageId]?.length) {
    return both('notes')
  }
  if (snapshot.inputState === 'present' || guest?.closeBlock === 'edits') {
    return both('edits')
  }

  // Grouping moves live pages and needs readable text, but no proof of discardability.
  const groupBlock = nested ? 'grouped' : !snapshot.text ? 'empty' : undefined
  if (local) {
    return { closeBlock: local, groupBlock }
  }
  if (guest?.inputSafe !== true) {
    return { closeBlock: guest?.closeBlock ?? 'guest', groupBlock }
  }
  return { closeBlock: snapshot.inputState === 'clear' ? undefined : 'controls', groupBlock }
}
