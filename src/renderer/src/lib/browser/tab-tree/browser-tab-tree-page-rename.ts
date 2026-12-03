import { useAppStore } from '@/store'
import { mirrorWorkspaceFromActivePage } from '@/store/slices/browser/pages/browser-page-records'
import { replaceTabBuckets } from '@/store/record-transitions/keyed-record-transitions'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import type { BrowserTabTreePage } from './browser-tab-tree-model'
import { readBrowserTabTreePage } from './browser-tab-tree-page-actions'

export function renameBrowserTabTreePage(
  candidate: BrowserTabTreePage,
  expected: Pick<BrowserPage, 'createdAt' | 'title' | 'customTitle' | 'url'>,
  title: string,
  canApply: () => boolean
): boolean {
  let applied = false
  useAppStore.setState((state) => {
    const page = readBrowserTabTreePage(state, candidate)
    const workspaces = state.browserTabsByWorktree[candidate.worktreeId] ?? []
    const workspace = workspaces.find((tab) => tab.id === candidate.workspaceId)
    if (
      !page ||
      !workspace ||
      !canApply() ||
      page.loading ||
      page.url !== expected.url ||
      page.createdAt !== expected.createdAt ||
      page.title !== expected.title ||
      page.customTitle !== expected.customTitle
    ) {
      return state
    }
    const pages = state.browserPagesByWorkspace[workspace.id].map((row) =>
      row.id === page.id ? { ...row, customTitle: title } : row
    )
    applied = true
    return {
      browserPagesByWorkspace: { ...state.browserPagesByWorkspace, [workspace.id]: pages },
      browserTabsByWorktree: replaceTabBuckets(state.browserTabsByWorktree, [
        [
          workspace.worktreeId,
          workspaces.map((row) =>
            row === workspace ? mirrorWorkspaceFromActivePage(workspace, pages) : row
          )
        ]
      ])
    }
  })
  return applied
}
