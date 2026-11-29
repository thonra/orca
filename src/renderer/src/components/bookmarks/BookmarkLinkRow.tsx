import { useRef, useState } from 'react'
import { Ellipsis, Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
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
  agentContext,
  purpose,
  onEdit,
  onRemove,
  removeLabel
}: {
  page: BookmarkPage
  source?: string
  agentContext?: {
    included: boolean
    update: (review: BookmarkAgentReview | null) => Promise<void>
  }
  purpose?: string
  onEdit: () => void
  onRemove: () => Promise<void>
  removeLabel?: string
}): React.JSX.Element {
  const t = useTranslate()
  const [review, setReview] = useState<BookmarkAgentReview | null>(null)
  const [pending, setPending] = useState(false)
  const actionsButton = useRef<HTMLButtonElement>(null)
  const includeButton = useRef<HTMLButtonElement>(null)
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
  const attributes = [
    source,
    origin,
    purpose,
    agentContext?.included
      ? t('bookmarks.includedInAgentContext', 'Included in Agent context')
      : null
  ].filter(Boolean)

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
    <li className="flex min-w-0 items-start gap-2 rounded-md px-2 py-2 hover:bg-accent">
      <Link2 className="mt-1 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className="block max-w-full truncate text-left text-sm font-medium hover:underline"
          title={page.url}
          onClick={() =>
            void openBookmarkInCurrentWorkspace(page.url).then(closeBookmarkPanel, (error: Error) =>
              toast.error(error.message)
            )
          }
        >
          {page.title}
        </button>
        <div className="truncate text-xs text-muted-foreground">{page.url}</div>
        <div className="mt-1 break-words text-xs text-muted-foreground">
          {attributes.join(' · ')}
        </div>
        {review && agentContext && !agentContext.included ? (
          <div className="mt-2 grid gap-2 rounded-md border p-2 text-sm">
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
              <Button size="sm" variant="ghost" disabled={pending} onClick={closeReview}>
                {t('bookmarks.cancel', 'Cancel')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={actionsButton}
            variant="ghost"
            size="icon-xs"
            aria-label={t('bookmarks.linkActions', 'Link actions')}
          >
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (includeButton.current) {
              event.preventDefault()
              includeButton.current.focus()
            }
          }}
        >
          <DropdownMenuItem onSelect={onEdit}>{t('bookmarks.edit', 'Edit')}</DropdownMenuItem>
          {agentContext ? (
            <DropdownMenuItem
              disabled={pending}
              onSelect={() => {
                if (agentContext.included) {
                  void updateAgentContext(null)
                } else {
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
    </li>
  )
}
