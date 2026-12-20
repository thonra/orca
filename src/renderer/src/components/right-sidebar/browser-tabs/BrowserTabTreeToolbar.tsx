import { useRef, useState } from 'react'
import { useShallow } from '@/store/shallow'
import { BrowserBookmarksButton } from '@/components/bookmarks/BrowserBookmarksButton'
import { useTranslate } from '@/i18n/use-translate'
import { useBrowserWorkspaceValue } from '@/lib/browser/workspace/use-browser-workspace-value'
import type { Worktree } from '../../../../../shared/worktree/types'
import { discoverBrowserTabTreeActionPages } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreeNode,
  type BrowserTabTreePinTarget
} from '@/lib/browser/tab-tree/browser-tab-tree-model'
import { workspacePinTarget } from '@/lib/browser/tab-tree/browser-tab-tree-projection'
import {
  discoverWorkspaceNamingCandidates,
  type TabNamingOwner
} from '@/lib/workspace/tabs/workspace-tab-naming-candidates'
import { NewBrowserTabTreeGroupButton } from './browser-tab-tree-group-controls'
import { WorkspaceTabActionsButton } from './WorkspaceTabActionsButton'
import { RenameWorkspaceTabsDialog } from './RenameWorkspaceTabsDialog'
import { BrowserTabOrganizationDialog } from './organization/BrowserTabOrganizationDialog'

export function BrowserTabTreeToolbar({
  nodes,
  workspace,
  scope,
  children
}: {
  nodes: readonly BrowserTabTreeNode[]
  workspace: Worktree | undefined
  scope?: BrowserTabTreePinTarget | null
  children?: React.ReactNode
}): React.JSX.Element {
  const owner = workspace
    ? { ...workspacePinTarget(workspace), workspaceName: workspace.displayName }
    : undefined
  const workspaceKey = JSON.stringify([
    owner?.executionHostId,
    owner?.worktreeId,
    owner?.worktreeInstanceId
  ])
  return (
    <WorkspaceTabTreeToolbar key={workspaceKey} owner={owner} nodes={nodes} scope={scope}>
      {children}
    </WorkspaceTabTreeToolbar>
  )
}

function WorkspaceTabTreeToolbar({
  owner,
  nodes,
  scope,
  children
}: {
  owner?: TabNamingOwner
  nodes: readonly BrowserTabTreeNode[]
  scope?: BrowserTabTreePinTarget | null
  children?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [dialog, setDialog] = useState<'rename' | 'organize' | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 border-b border-border px-2 py-1">
        {children}
        <NewBrowserTabTreeGroupButton disabled={!owner} scope={scope} />
        <BrowserBookmarksButton />
        <WorkspaceTabActionsButton
          owner={owner}
          triggerRef={triggerRef}
          actions={[
            {
              label: t('browser.tabActions.rename', 'Rename tabs'),
              select: () => setDialog('rename')
            },
            {
              label: t('browser.organize.title', 'Organize web tabs'),
              select: () => setDialog('organize')
            }
          ]}
        />
      </div>
      {owner && dialog === 'rename' ? (
        <WorkspaceTabRename
          owner={owner}
          nodes={nodes}
          onClose={() => setDialog(null)}
          triggerRef={triggerRef}
        />
      ) : null}
      {owner && dialog === 'organize' ? (
        <BrowserTabOrganizationDialog
          owner={owner}
          showTreeScope={discoverBrowserTabTreeActionPages(nodes, owner, 'tree').some(
            (page) => !sameBrowserTabTreeOwner(page, owner)
          )}
          onClose={() => setDialog(null)}
          returnFocus={() => triggerRef.current?.focus()}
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
  const tabCounts = useBrowserWorkspaceValue(
    'rename',
    useShallow((state) => {
      const tabs = discoverWorkspaceNamingCandidates(state, owner)
      return {
        agent: tabs.filter((tab) => tab.kind === 'agent').length,
        terminal: tabs.filter((tab) => tab.kind === 'terminal').length
      }
    })
  )
  const treePages = discoverBrowserTabTreeActionPages(nodes, owner, 'tree')
  const workspacePageCount = treePages.filter((page) => sameBrowserTabTreeOwner(page, owner)).length
  return (
    <RenameWorkspaceTabsDialog
      owner={owner}
      counts={{ ...tabCounts, web: workspacePageCount }}
      treePageCount={treePages.length}
      showTreeScope={treePages.length > workspacePageCount}
      onClose={onClose}
      returnFocus={() => triggerRef.current?.focus({ preventScroll: true })}
    />
  )
}
