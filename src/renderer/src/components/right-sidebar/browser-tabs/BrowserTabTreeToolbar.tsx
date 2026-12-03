import { useRef, useState } from 'react'
import { BrowserBookmarksButton } from '@/components/bookmarks/BrowserBookmarksButton'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { discoverBrowserTabTreeActionPages } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreeNode
} from '@/lib/browser/tab-tree/browser-tab-tree-model'
import { workspacePinTarget } from '@/lib/browser/tab-tree/browser-tab-tree-projection'
import {
  discoverWorkspaceNamingCandidates,
  type TabNamingOwner
} from '@/lib/workspace/tabs/workspace-tab-naming-candidates'
import { NewBrowserTabTreeGroupButton } from './browser-tab-tree-group-controls'
import { WorkspaceTabActionsButton } from './WorkspaceTabActionsButton'
import { RenameWorkspaceTabsDialog } from './RenameWorkspaceTabsDialog'

export function BrowserTabTreeToolbar({
  nodes
}: {
  nodes: readonly BrowserTabTreeNode[]
}): React.JSX.Element {
  const workspace = useActiveWorktree()
  const owner = workspace
    ? { ...workspacePinTarget(workspace), workspaceName: workspace.displayName }
    : undefined
  const workspaceKey = JSON.stringify([
    owner?.executionHostId,
    owner?.worktreeId,
    owner?.worktreeInstanceId
  ])
  return <WorkspaceTabTreeToolbar key={workspaceKey} owner={owner} nodes={nodes} />
}

function WorkspaceTabTreeToolbar({
  owner,
  nodes
}: {
  owner?: TabNamingOwner
  nodes: readonly BrowserTabTreeNode[]
}): React.JSX.Element {
  const t = useTranslate()
  const [renaming, setRenaming] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 border-b border-border px-2 py-1">
        <NewBrowserTabTreeGroupButton disabled={!owner} />
        <BrowserBookmarksButton />
        <WorkspaceTabActionsButton
          owner={owner}
          triggerRef={triggerRef}
          actions={[
            {
              label: t('browser.tabActions.rename', 'Rename tabs'),
              select: () => setRenaming(true)
            }
          ]}
        />
      </div>
      {owner && renaming ? (
        <WorkspaceTabRename
          owner={owner}
          nodes={nodes}
          onClose={() => setRenaming(false)}
          triggerRef={triggerRef}
        />
      ) : null}
    </>
  )
}

function WorkspaceTabRename({
  owner,
  nodes,
  onClose,
  triggerRef
}: {
  owner: TabNamingOwner
  nodes: readonly BrowserTabTreeNode[]
  onClose: () => void
  triggerRef: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const tabs = discoverWorkspaceNamingCandidates(useAppStore.getState(), owner)
  const treePages = discoverBrowserTabTreeActionPages(nodes, owner, 'tree')
  const workspacePageCount = treePages.filter((page) => sameBrowserTabTreeOwner(page, owner)).length
  return (
    <RenameWorkspaceTabsDialog
      owner={owner}
      counts={{
        agent: tabs.filter(({ kind }) => kind === 'agent').length,
        terminal: tabs.filter(({ kind }) => kind === 'terminal').length,
        web: workspacePageCount
      }}
      treePageCount={treePages.length}
      showTreeScope={treePages.length > workspacePageCount}
      onClose={onClose}
      triggerRef={triggerRef}
    />
  )
}
