import { Bookmark } from 'lucide-react'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace/identity/workspace-scope'
import { workspaceBookmarkContext } from '../../../../shared/project/bookmarks/workspace-bookmark-context'
import { BookmarkInformation } from './BookmarkInformation'
import { GlobalBookmarks } from './GlobalBookmarks'
import {
  bookmarkLibraryForContext,
  closeBookmarkPanel,
  loadBookmarkLibrary,
  openGlobalBookmarks,
  useBookmarkState
} from './bookmark-state'
import { bookmarkSourcesForWorkspace } from './bookmark-workspace-context'
import { cancelActiveBookmarkEditor } from './BookmarkForms'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'

export function GlobalBookmarksButton(): React.JSX.Element | null {
  const t = useTranslate()
  if (!window.api?.bookmarks) {
    return null
  }
  const label = t('bookmarks.library', 'Global Bookmarks')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground"
          aria-label={label}
          onClick={openGlobalBookmarks}
        >
          <Bookmark className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function BookmarkPanelHost(): React.JSX.Element | null {
  const t = useTranslate()
  const panel = useBookmarkState((state) => state.panel)
  const library = useBookmarkState((state) => state.library)
  const error = useBookmarkState((state) => state.error)
  if (!panel) {
    return null
  }
  const info = panel.kind === 'info' ? panel : null
  const label =
    info?.scope.kind === 'group'
      ? t('bookmarks.groupInfo', 'Group Info')
      : t('bookmarks.projectInfo', 'Project Info')
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) {
          closeBookmarkPanel()
        }
      }}
    >
      <SheetContent onEscapeKeyDown={cancelActiveBookmarkEditor}>
        <div className="shrink-0 border-b pr-8">
          <SheetHeader>
            <SheetTitle>{info?.name ?? t('bookmarks.library', 'Global Bookmarks')}</SheetTitle>
            <SheetDescription>
              {info
                ? label
                : t('bookmarks.librarySummary', 'Saved pages and folders for this Orca profile.')}
            </SheetDescription>
          </SheetHeader>
        </div>
        <div className="min-h-0 overflow-y-auto scrollbar-sleek">
          <div className="grid grid-cols-1 gap-5 px-4 py-4">
            {error ? (
              <div className="grid justify-items-start gap-2">
                <p role="alert" className="text-sm text-destructive">
                  {t('bookmarks.readFailed', 'The bookmark library could not be read.')}
                </p>
                <Button variant="outline" size="sm" onClick={() => void loadBookmarkLibrary()}>
                  {t('bookmarks.retry', 'Retry')}
                </Button>
              </div>
            ) : null}
            {library ? (
              info ? (
                <>
                  <BookmarkInformation
                    key={`${info.scope.kind}:${info.scope.id}`}
                    scope={info.scope}
                    library={library}
                  />
                  <BookmarkContextPreview />
                </>
              ) : (
                <GlobalBookmarks library={library} />
              )
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function BookmarkContextPreview(): React.JSX.Element | null {
  const t = useTranslate()
  const library = useBookmarkState(bookmarkLibraryForContext)
  const context = useAppStore((state) => {
    const worktree = getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId)
    if (!worktree) {
      return null
    }
    return library
      ? workspaceBookmarkContext(
          library,
          bookmarkSourcesForWorkspace(
            state,
            worktree,
            state.activeWorkspaceExecutionHostId ?? undefined
          )
        )
      : ''
  })
  const workspaceName = useAppStore((state) => {
    const worktree = getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId)
    return worktree
      ? findKnownWorktreeById(state, worktree, state.activeWorkspaceExecutionHostId ?? undefined)
          ?.displayName
      : undefined
  })
  if (context === null) {
    return null
  }
  return (
    <details className="border-t pt-4">
      <summary className="cursor-pointer text-sm font-medium">
        {workspaceName
          ? t('bookmarks.previewNamedContext', 'Agent startup context for {{workspace}}', {
              workspace: workspaceName
            })
          : t('bookmarks.previewContext', 'Agent startup context for the current workspace')}
      </summary>
      {context ? (
        <pre className="mt-2 whitespace-pre-wrap wrap-anywhere rounded-md border bg-muted p-3 text-xs">
          {context}
        </pre>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          {library
            ? t('bookmarks.noContext', 'The current workspace has no saved startup context.')
            : t('bookmarks.contextUnavailable', 'Startup context is temporarily unavailable.')}
        </p>
      )}
    </details>
  )
}
