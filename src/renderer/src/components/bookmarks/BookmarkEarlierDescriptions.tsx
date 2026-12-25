import { X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type {
  BookmarkLibrary,
  BookmarkScope
} from '../../../../shared/project/bookmarks/bookmark-contract'
import { earlierBookmarkDescriptions } from '../../../../shared/project/bookmarks/bookmark-project-succession'
import { useBookmarkProjectIdentities } from './bookmark-project-identities'
import { changeBookmarkLibrary } from './bookmark-state'

export function BookmarkEarlierDescriptions({
  library,
  scope
}: {
  library: BookmarkLibrary
  scope: BookmarkScope
}): React.JSX.Element {
  const t = useTranslate()
  const projects = useBookmarkProjectIdentities()
  return (
    <>
      {earlierBookmarkDescriptions(library, projects, scope).map((earlier) => (
        <div
          key={earlier.scope.id}
          className="mt-1 flex min-w-0 items-start gap-2 rounded-lg border border-border bg-card/50 px-3 py-2"
        >
          <div className="grid min-w-0 flex-1 gap-1">
            <p className="text-xs text-muted-foreground">
              {t('bookmarks.earlierDescription', "From before this project's remote changed")}
            </p>
            <p className="select-text whitespace-pre-wrap break-words text-sm">
              {earlier.description}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('bookmarks.removeEarlierDescription', 'Remove earlier description')}
            onClick={() =>
              void changeBookmarkLibrary({
                type: 'describe',
                scope: earlier.scope,
                description: ''
              }).catch((error: Error) => toast.error(error.message))
            }
          >
            <X className="size-4" />
          </Button>
        </div>
      ))}
    </>
  )
}
