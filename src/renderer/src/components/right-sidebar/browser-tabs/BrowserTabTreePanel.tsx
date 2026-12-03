import { useMemo, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react'
import { ChevronRight, Folder } from 'lucide-react'
import { toast } from 'sonner'
import { BrowserFavicon } from '@/components/browser-pane/describe-page/browser-favicon'
import { requestBrowserFocus } from '@/components/browser-pane/host-guest/input/browser-focus'
import { Button } from '@/components/ui/button'
import { BrowserBookmarksButton } from '@/components/bookmarks/BrowserBookmarksButton'
import { useTranslate } from '@/i18n/use-translate'
import { activateBrowserPagePaletteResult } from '@/lib/browser/palette/browser-page-palette-activation'
import {
  useBrowserTabTreeContext,
  workspacePinTarget,
  type BrowserTabTreeNode
} from '@/lib/browser/tab-tree/browser-tab-tree-projection'
import {
  beginBrowserTabTreeDrag,
  BROWSER_TAB_TREE_DRAG_TYPE,
  browserTabTreeNodeId,
  endBrowserTabTreeDrag,
  moveBrowserTabTreeBranch,
  useBrowserTabTreeStore,
  type BrowserTabTreePinTarget
} from '@/lib/browser/tab-tree/browser-tab-tree-state'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import {
  BrowserTabTreeGroupActions,
  NewBrowserTabTreeGroupButton
} from './browser-tab-tree-group-controls'
import { BrowserTabTreePageMenu } from './BrowserTabTreePageMenu'
import { BotGroupBrowserAddUrl, BotGroupBrowserOpenPage } from './bot-group-browser-open-controls'
import {
  botGroupBrowserUnavailableMessage,
  getBotGroupBrowserHome,
  resolveBotGroupBrowserRoute
} from '@/lib/browser/workspace/bot-group-browser-owner'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-app-store-with-host-statuses'
import type { BotGroup } from '../../../../../shared/bots/bot-group'

type DropPosition = 'before' | 'inside' | 'after'
type DropIndicator = { nodeId: string; position: DropPosition }

function getDropPosition(event: DragEvent<HTMLDivElement>): DropPosition {
  const { top, height } = event.currentTarget.getBoundingClientRect()
  const offset = event.clientY - top
  if (offset < height / 4) {
    return 'before'
  }
  if (offset > (height * 3) / 4) {
    return 'after'
  }
  return 'inside'
}

export default function BrowserTabTreePanel({
  botGroup
}: {
  botGroup: BotGroup | null
}): React.JSX.Element {
  const t = useTranslate()
  const home = useAppStore((state) =>
    botGroup ? getBotGroupBrowserHome(state, botGroup) : undefined
  )
  const scope = useMemo(
    () => (botGroup ? (home ? workspacePinTarget(home) : null) : undefined),
    [home, botGroup]
  )
  const { nodes, owner } = useBrowserTabTreeContext(scope)
  const groupOwner =
    botGroup && home
      ? { groupId: botGroup.id, hostId: botGroup.hostId, instanceId: home.instanceId }
      : null
  const canOpenGroupPage = useAppStoreWithHostStatuses((state, statuses) =>
    Boolean(home && groupOwner && resolveBotGroupBrowserRoute(state, home.id, groupOwner, statuses))
  )
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null)

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background"
      onDragEnd={() => {
        endBrowserTabTreeDrag()
        setDropIndicator(null)
      }}
      onDragLeave={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setDropIndicator(null)
        }
      }}
    >
      <div
        className={cn(
          'flex shrink-0 items-center justify-end gap-1 border-b border-border px-2 py-1',
          botGroup && 'flex-wrap'
        )}
      >
        {home && groupOwner && canOpenGroupPage && (
          <BotGroupBrowserAddUrl worktreeId={home.id} owner={groupOwner} />
        )}
        <NewBrowserTabTreeGroupButton
          key={JSON.stringify([owner?.hostId, owner?.id, owner?.instanceId])}
          disabled={!owner}
          scope={scope}
        />
        <BrowserBookmarksButton />
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-2 pe-1">
        {botGroup && !canOpenGroupPage && (
          <p role="status" className="py-3 ps-4 pe-3 text-sm text-muted-foreground">
            {botGroupBrowserUnavailableMessage()}
          </p>
        )}
        {nodes.length === 0 ? (
          (!botGroup || canOpenGroupPage) && (
            <div className="space-y-2 py-3 ps-4 pe-3">
              <p className="text-sm text-muted-foreground">
                {t('browser.tabTree.empty', 'No browser tabs in this workspace tree')}
              </p>
              {home && groupOwner && (
                <BotGroupBrowserOpenPage worktreeId={home.id} owner={groupOwner} />
              )}
            </div>
          )
        ) : (
          <ul
            data-browser-tab-tree
            tabIndex={-1}
            aria-label={t('browser.tabTree.title', 'Browser Tabs')}
          >
            <BrowserTabTreeRows
              nodes={nodes}
              parentNodeId={null}
              dropIndicator={dropIndicator}
              setDropIndicator={setDropIndicator}
              scope={scope}
            />
          </ul>
        )}
      </div>
    </div>
  )
}

type BrowserTabTreeDragState = {
  dropIndicator: DropIndicator | null
  setDropIndicator: Dispatch<SetStateAction<DropIndicator | null>>
  scope?: BrowserTabTreePinTarget | null
}

function BrowserTabTreeRows({
  nodes,
  parentNodeId,
  dropIndicator,
  setDropIndicator,
  scope
}: {
  nodes: readonly BrowserTabTreeNode[]
  parentNodeId: string | null
} & BrowserTabTreeDragState): React.JSX.Element[] {
  return nodes.map((node, index) => {
    const next = nodes[index + 1]
    return (
      <BrowserTabTreeRow
        key={browserTabTreeNodeId(node)}
        node={node}
        parentNodeId={parentNodeId}
        nextNodeId={next ? browserTabTreeNodeId(next) : undefined}
        dropIndicator={dropIndicator}
        setDropIndicator={setDropIndicator}
        scope={scope}
      />
    )
  })
}

function BrowserTabTreeRow({
  node,
  parentNodeId,
  nextNodeId,
  dropIndicator,
  setDropIndicator,
  scope
}: {
  node: BrowserTabTreeNode
  parentNodeId: string | null
  nextNodeId?: string
} & BrowserTabTreeDragState): React.JSX.Element {
  const t = useTranslate()
  const nodeId = browserTabTreeNodeId(node)
  const collapsed = useBrowserTabTreeStore((state) => state.collapsedByPageId[nodeId] === true)
  const toggleCollapsed = useBrowserTabTreeStore((state) => state.toggleCollapsed)
  const isGroup = node.kind === 'group'
  const canExpand = isGroup || node.children.length > 0
  const active = !isGroup && node.active
  const title = isGroup
    ? node.title
    : node.title || node.url || t('browser.tabTree.newTab', 'New tab')
  const titleWithWorkspace = t('browser.tabTree.titleWithWorkspace', '{{title}} ({{workspace}})', {
    title,
    workspace: node.workspaceName
  })
  const position = dropIndicator?.nodeId === nodeId ? dropIndicator.position : null
  const rowButton = (
    <Button
      type="button"
      variant="ghost-inset"
      size="tree-row"
      className="min-w-0 flex-1 justify-start"
      aria-current={active ? 'true' : undefined}
      aria-label={titleWithWorkspace}
      title={titleWithWorkspace}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(BROWSER_TAB_TREE_DRAG_TYPE, nodeId)
        event.dataTransfer.effectAllowed = 'copyMove'
        if (scope === undefined) {
          beginBrowserTabTreeDrag(nodeId)
        }
      }}
      onClick={() => {
        if (isGroup) {
          toggleCollapsed(nodeId)
          return
        }
        const result = activateBrowserPagePaletteResult(node)
        if (result.status === 'activated') {
          requestBrowserFocus({ pageId: result.pageId, target: result.focusTarget })
        } else if (result.status === 'failed') {
          toast.error(t('browser.tabTree.unavailable', 'Browser tab is no longer available'))
        }
      }}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1 font-normal">
        {isGroup ? (
          <Folder className="size-3" aria-hidden="true" />
        ) : (
          <BrowserFavicon
            faviconUrl={node.faviconUrl}
            className="size-3"
            fallbackClassName="text-muted-foreground"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-start">{title}</span>
      </span>
    </Button>
  )

  return (
    <li
      data-browser-tab-tree-page-id={isGroup ? undefined : node.pageId}
      data-browser-tab-tree-group-id={isGroup ? node.groupId : undefined}
    >
      <div
        className={cn(
          'relative flex min-w-0 items-center rounded-sm',
          (active || position === 'inside') && 'bg-accent text-accent-foreground',
          position === 'inside' && 'ring-1 ring-inset ring-ring'
        )}
        data-current={active ? 'true' : undefined}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(BROWSER_TAB_TREE_DRAG_TYPE)) {
            return
          }
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          const nextPosition = getDropPosition(event)
          setDropIndicator((previous) =>
            previous?.nodeId === nodeId && previous.position === nextPosition
              ? previous
              : { nodeId, position: nextPosition }
          )
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.types.includes(BROWSER_TAB_TREE_DRAG_TYPE)) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          setDropIndicator(null)
          const draggedNodeId = event.dataTransfer.getData(BROWSER_TAB_TREE_DRAG_TYPE)
          endBrowserTabTreeDrag()
          const placement = getDropPosition(event)
          if (placement === 'inside') {
            if (moveBrowserTabTreeBranch(draggedNodeId, nodeId, undefined, scope) && collapsed) {
              toggleCollapsed(nodeId)
            }
          } else {
            moveBrowserTabTreeBranch(
              draggedNodeId,
              parentNodeId,
              placement === 'before' ? nodeId : nextNodeId,
              scope
            )
          }
        }}
      >
        {position && position !== 'inside' && (
          <div
            className={cn(
              'pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-ring',
              position === 'before' ? 'top-0' : 'bottom-0'
            )}
            aria-hidden
          />
        )}
        {canExpand ? (
          <Button
            type="button"
            variant="disclosure"
            size="icon-xs"
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? t('browser.tabTree.expandBranch', 'Expand {{title}}', { title })
                : t('browser.tabTree.collapseBranch', 'Collapse {{title}}', { title })
            }
            onClick={() => toggleCollapsed(nodeId)}
          >
            <ChevronRight
              className={cn(
                'ms-1 size-3 text-muted-foreground motion-safe:transition-transform',
                !collapsed && 'rotate-90'
              )}
              aria-hidden="true"
            />
          </Button>
        ) : (
          <span className="w-6 shrink-0" aria-hidden />
        )}
        {isGroup ? (
          rowButton
        ) : (
          <BrowserTabTreePageMenu node={node}>{rowButton}</BrowserTabTreePageMenu>
        )}
        {isGroup ? (
          <BrowserTabTreeGroupActions groupId={node.groupId} title={title} scope={scope} />
        ) : null}
      </div>
      {node.children.length > 0 && !collapsed && (
        <ul className="relative ps-4 before:pointer-events-none before:absolute before:inset-y-0 before:start-3.5 before:w-px before:bg-border">
          <BrowserTabTreeRows
            nodes={node.children}
            parentNodeId={nodeId}
            dropIndicator={dropIndicator}
            setDropIndicator={setDropIndicator}
            scope={scope}
          />
        </ul>
      )}
    </li>
  )
}
