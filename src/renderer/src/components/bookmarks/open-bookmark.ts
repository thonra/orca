import { useAppStore } from '@/store'
import { openWorkspaceBrowserTabForLink } from '@/lib/browser/workspace/workspace-browser-tab-open'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace/identity/workspace-scope'
import { webBookmarkUrl } from '../../../../shared/project/bookmarks/bookmark-contract'

export async function openBookmarkInCurrentWorkspace(rawUrl: string): Promise<'opened' | 'reused'> {
  const url = webBookmarkUrl(rawUrl)
  if (!url) {
    throw new Error('This page does not have a supported web URL.')
  }
  const state = useAppStore.getState()
  const worktree = getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId)
  if (!state.workspaceSessionReady || !worktree) {
    throw new Error('Select a workspace in Orca, then try again.')
  }
  const result = await openWorkspaceBrowserTabForLink({
    workspaceId: worktree,
    url,
    intent: { kind: 'url' },
    focusOnCreate: true,
    linkContext: { linkIntent: null, reuseWebsite: true }
  })
  if (result.status !== 'opened') {
    throw new Error('Orca could not open the page. Check that the workspace browser is available.')
  }
  return result.reused ? 'reused' : 'opened'
}
