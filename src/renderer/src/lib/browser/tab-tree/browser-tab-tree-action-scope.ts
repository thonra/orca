import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreeNode,
  type BrowserTabTreePage,
  type BrowserTabTreePinTarget
} from './browser-tab-tree-model'

export type BrowserTabTreeActionScope = 'workspace' | 'tree'

export function browserTabTreeActionPageKey(page: BrowserTabTreePage): string {
  return JSON.stringify([
    page.executionHostId,
    page.worktreeId,
    page.worktreeInstanceId,
    page.workspaceId,
    page.pageId
  ])
}

export function discoverBrowserTabTreeActionPages(
  nodes: readonly BrowserTabTreeNode[],
  owner: BrowserTabTreePinTarget,
  scope: BrowserTabTreeActionScope
): BrowserTabTreePage[] {
  const pages = new Map<string, BrowserTabTreePage>()
  function visit(branch: readonly BrowserTabTreeNode[]): void {
    for (const node of branch) {
      if (node.kind !== 'group' && (scope === 'tree' || sameBrowserTabTreeOwner(node, owner))) {
        pages.set(browserTabTreeActionPageKey(node), node)
      }
      visit(node.children)
    }
  }
  visit(nodes)
  return [...pages.values()]
}
