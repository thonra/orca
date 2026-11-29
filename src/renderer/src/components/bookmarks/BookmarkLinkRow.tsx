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
import type { BookmarkPage } from '../../../../shared/project/bookmarks/bookmark-contract'
import { closeBookmarkPanel } from './bookmark-state'
import { openBookmarkInCurrentWorkspace } from './open-bookmark'

export function BookmarkLinkRow({
  page,
  source,
  purpose,
  onEdit,
  onRemove,
  removeLabel
}: {
  page: BookmarkPage
  source?: string
  purpose?: string
  onEdit: () => void
  onRemove: () => Promise<void>
  removeLabel?: string
}): React.JSX.Element {
  const t = useTranslate()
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
        {source || purpose ? (
          <div className="mt-1 break-words text-xs text-muted-foreground">
            {source}
            {source && purpose ? ' · ' : ''}
            {purpose}
          </div>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('bookmarks.linkActions', 'Link actions')}
          >
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onEdit}>{t('bookmarks.edit', 'Edit')}</DropdownMenuItem>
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
