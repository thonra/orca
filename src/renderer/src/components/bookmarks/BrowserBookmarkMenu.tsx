import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Bookmark, BookmarkPlus } from 'lucide-react'
import { toast } from 'sonner'
import {
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { webBookmarkUrl } from '../../../../shared/project/bookmarks/bookmark-contract'
import type { BookmarkMutation } from '../../../../shared/project/bookmarks/bookmark-contract'
import { changeBookmarkLibrary, openGlobalBookmarks } from './bookmark-state'
import { readBrowserBookmarkSources } from './bookmark-workspace-context'

export function BrowserBookmarkMenu({
  browserPageId,
  deferUntilClose
}: {
  browserPageId: string
  deferUntilClose: (callback: () => void) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const page = useAppStoreKey('browserPagesByWorkspace', (value) =>
    Object.values(value)
      .flat()
      .find((entry) => entry.id === browserPageId)
  )
  if (!window.api?.bookmarks) {
    return null
  }
  const url = page ? webBookmarkUrl(page.url) : null
  const sources = page ? readBrowserBookmarkSources(page.worktreeId) : []
  const global = t('bookmarks.library', 'Global Bookmarks')
  const save = (mutation: BookmarkMutation, label: string): void => {
    void changeBookmarkLibrary(mutation).then(
      () => toast.success(t('bookmarks.savedTo', 'Saved to {{label}}', { label })),
      (error: Error) => toast.error(error.message)
    )
  }
  const entry = url ? { title: (page?.title.trim() || url).slice(0, 256), url } : null
  return (
    <>
      {entry ? (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <BookmarkPlus className="size-4" />
            {t('bookmarks.savePage', 'Save this page')}
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent data-browser-page-menu-id={browserPageId}>
              <DropdownMenuItem
                onSelect={() =>
                  save(
                    { type: 'saveGlobal', page: entry, folderId: null, origin: 'orca-browser' },
                    global
                  )
                }
              >
                {global}
              </DropdownMenuItem>
              {sources.map(({ scope, name }) => {
                const label =
                  scope.kind === 'group'
                    ? t('bookmarks.groupLabel', 'Group · {{name}}', { name })
                    : t('bookmarks.projectLabel', 'Project · {{name}}', { name })
                return (
                  <DropdownMenuItem
                    key={`${scope.kind}:${scope.id}`}
                    onSelect={() =>
                      save(
                        {
                          type: 'savePage',
                          scope,
                          page: entry,
                          purpose: '',
                          origin: 'orca-browser'
                        },
                        label
                      )
                    }
                  >
                    {label}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      ) : null}
      <DropdownMenuItem onSelect={() => deferUntilClose(openGlobalBookmarks)}>
        <Bookmark className="size-4" />
        {global}
      </DropdownMenuItem>
    </>
  )
}
