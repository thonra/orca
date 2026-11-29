import { useRef, useState } from 'react'
import { Bookmark, Ellipsis, Globe, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { toast } from 'sonner'
import type {
  BookmarkAgentReview,
  BookmarkPage
} from '../../../../shared/project/bookmarks/bookmark-contract'
import { closeBookmarkPanel } from './bookmark-state'
import { openBookmarkInCurrentWorkspace } from './open-bookmark'

export function BookmarkLinkRow({
  page,
  source,
  variant = 'info',
  linked = false,
  agentContext,
  purpose,
  onEdit,
  onRemove,
  onOpened = closeBookmarkPanel,
  removeLabel
}: {
  page: BookmarkPage
  source?: string
  variant?: 'info' | 'compact' | 'tree'
  linked?: boolean
  agentContext?: {
    included: boolean
    update: (review: BookmarkAgentReview | null) => Promise<void>
  }
  purpose?: string
  onEdit?: () => void
  onRemove?: () => Promise<void>
  onOpened?: () => void
  removeLabel?: string
}): React.JSX.Element {
  const t = useTranslate()
  const compact = variant !== 'info'
  const tree = variant === 'tree'
  const [review, setReview] = useState<BookmarkAgentReview | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  const [pending, setPending] = useState(false)
  const actionsButton = useRef<HTMLButtonElement>(null)
  const includeButton = useRef<HTMLButtonElement>(null)
  const closeDetailsButton = useRef<HTMLButtonElement>(null)
  const editAfterMenuClose = useRef(false)
  const closeReview = (): void => {
    setReview(null)
    actionsButton.current?.focus()
  }
  const origin = {
    manual: t('bookmarks.originManual', 'Manual entry'),
    'orca-browser': t('bookmarks.originOrca', 'Saved from Orca browser'),
    chrome: t('bookmarks.originChrome', 'Saved from Chrome'),
    unrecorded: t('bookmarks.originUnrecorded', 'Original source unrecorded')
  }[page.origin ?? 'unrecorded']
  const Icon = linked ? Bookmark : Globe
  const domain = new URL(page.url).hostname

  async function updateAgentContext(next: BookmarkAgentReview | null): Promise<void> {
    setPending(true)
    try {
      await agentContext?.update(next)
      if (next) {
        closeReview()
      }
    } catch (error) {
      console.error('[bookmarks] Could not update Agent context inclusion', error)
      toast.error(
        t(
          'bookmarks.reviewFailed',
          'Could not update Agent context. Review the current link and try again.'
        )
      )
    }
    setPending(false)
  }
  return (
    <li
      className={cn(
        'flex min-w-0 gap-2',
        compact
          ? 'items-center rounded-md pe-1 hover:bg-accent'
          : 'items-start px-3 py-2.5 first:rounded-t-lg last:rounded-b-lg hover:bg-accent/50'
      )}
    >
      {compact ? null : (
        <div className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
          <Icon aria-hidden="true" className="size-4" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className={cn(
            'max-w-full cursor-pointer text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            tree ? 'rounded-sm text-xs font-normal' : 'rounded-md text-sm font-medium',
            compact ? 'flex w-full flex-col justify-center px-2' : 'line-clamp-2 wrap-anywhere',
            compact && (tree ? 'min-h-6' : 'min-h-8'),
            compact && source && (tree ? 'py-0.5' : 'py-1')
          )}
          title={compact ? page.url : page.title}
          aria-description={page.url}
          onClick={() =>
            void openBookmarkInCurrentWorkspace(page.url).then(onOpened, (error: Error) =>
              toast.error(error.message)
            )
          }
        >
          {compact ? (
            <>
              <span
                className={cn(
                  'flex w-full min-w-0 items-baseline justify-between',
                  tree ? 'gap-2' : 'gap-3'
                )}
              >
                <span className="truncate">{page.title}</span>
                <span className="max-w-[42%] shrink-0 truncate text-xs font-normal text-muted-foreground">
                  {domain}
                </span>
              </span>
              {source ? (
                <span
                  className="w-full truncate text-xs font-normal text-muted-foreground"
                  title={source}
                >
                  {source}
                </span>
              ) : null}
            </>
          ) : (
            page.title
          )}
        </button>
        {compact ? null : (
          <>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
              <span className="min-w-0 truncate" title={domain}>
                {domain}
              </span>
              {source ? <span>{source}</span> : null}
            </div>
            {purpose ? (
              <p className="mt-1 wrap-anywhere text-xs text-muted-foreground">{purpose}</p>
            ) : null}
            {agentContext?.included ? (
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <ShieldCheck aria-hidden="true" className="size-3.5 shrink-0" />
                {t('bookmarks.includedInAgentContext', 'Included in Agent context')}
              </p>
            ) : null}
          </>
        )}
        {showDetails ? (
          <div
            data-bookmark-inline-editor
            className="mt-2.5 grid min-w-0 gap-1.5 border-t border-border pt-2 text-xs"
          >
            <p className="wrap-anywhere select-text">{page.url}</p>
            <p className="text-muted-foreground">{origin}</p>
            <div className="flex justify-end">
              <Button
                ref={closeDetailsButton}
                variant="ghost"
                size="toolbar"
                data-bookmark-editor-cancel
                onClick={() => {
                  setShowDetails(false)
                  actionsButton.current?.focus()
                }}
              >
                {t('bookmarks.closeDetails', 'Close details')}
              </Button>
            </div>
          </div>
        ) : null}
        {review && agentContext && !agentContext.included ? (
          <div
            data-bookmark-inline-editor
            className="mt-2.5 grid gap-2 border-t border-border pt-2 text-xs"
          >
            <p>
              {t(
                'bookmarks.reviewLinkHelp',
                'Include this title, URL and purpose in new Agent prompts for this scope.'
              )}
            </p>
            <p className="wrap-anywhere font-medium">{review.title}</p>
            <p className="wrap-anywhere text-muted-foreground">{review.url}</p>
            {review.purpose ? <p className="wrap-anywhere">{review.purpose}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button
                ref={includeButton}
                size="sm"
                disabled={pending}
                onClick={() => void updateAgentContext(review)}
              >
                {t('bookmarks.includeInAgentContext', 'Include in Agent context')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                data-bookmark-editor-cancel
                onClick={closeReview}
              >
                {t('bookmarks.cancel', 'Cancel')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      {onEdit && onRemove ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              ref={actionsButton}
              variant={compact ? 'ghost-on-accent-inset' : 'ghost-inset'}
              size="icon-xs"
              aria-label={t('bookmarks.linkActions', 'Link actions')}
              title={compact ? t('bookmarks.linkActions', 'Link actions') : undefined}
            >
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              if (editAfterMenuClose.current) {
                editAfterMenuClose.current = false
                // Let the menu restore its trigger before the form captures focus.
                queueMicrotask(onEdit)
              } else if (includeButton.current) {
                event.preventDefault()
                includeButton.current.focus()
              } else if (closeDetailsButton.current) {
                event.preventDefault()
                closeDetailsButton.current.focus()
              }
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                editAfterMenuClose.current = true
              }}
            >
              {t('bookmarks.edit', 'Edit')}
            </DropdownMenuItem>
            {compact ? null : (
              <DropdownMenuItem
                onSelect={() => {
                  setReview(null)
                  setShowDetails(true)
                }}
              >
                {t('bookmarks.linkDetails', 'Link details')}
              </DropdownMenuItem>
            )}
            {agentContext ? (
              <DropdownMenuItem
                disabled={pending}
                onSelect={() => {
                  if (agentContext.included) {
                    void updateAgentContext(null)
                  } else {
                    setShowDetails(false)
                    setReview({ title: page.title, url: page.url, purpose: purpose ?? '' })
                  }
                }}
              >
                {agentContext.included
                  ? t('bookmarks.excludeFromAgentContext', 'Remove from Agent context')
                  : t('bookmarks.reviewForAgentContext', 'Review for Agent context')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => void onRemove().catch((error: Error) => toast.error(error.message))}
            >
              {removeLabel ?? t('bookmarks.delete', 'Delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  )
}
