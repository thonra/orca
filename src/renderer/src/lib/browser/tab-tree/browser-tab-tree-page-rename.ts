import { useAppStore } from '@/store'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import type { BrowserTabTreePage } from './browser-tab-tree-model'
import { readBrowserTabTreePage } from './browser-tab-tree-page-actions'

export function renameBrowserTabTreePage(
  candidate: BrowserTabTreePage,
  expected: Pick<BrowserPage, 'createdAt' | 'title' | 'customTitle' | 'url'>,
  title: string,
  canApply: () => boolean
): boolean {
  const state = useAppStore.getState()
  const page = readBrowserTabTreePage(state, candidate)
  if (
    !page ||
    !canApply() ||
    page.loading ||
    page.url !== expected.url ||
    page.createdAt !== expected.createdAt ||
    page.title !== expected.title ||
    page.customTitle !== expected.customTitle
  ) {
    return false
  }
  state.updateBrowserPageState(page.id, {}, undefined, { expected: page, title })
  return readBrowserTabTreePage(useAppStore.getState(), candidate)?.customTitle === title
}
