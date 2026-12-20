import { getBrowserPageRemoteOwnerEnvironmentId } from '@/runtime/browser/ownership/remote-browser-tab-ownership'
import type { AppState } from '@/store/types'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../../../../shared/workspace-layout/layout-owner-switch'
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
    ORCA_LAYOUT_OWNER_IS_MAIN ||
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
