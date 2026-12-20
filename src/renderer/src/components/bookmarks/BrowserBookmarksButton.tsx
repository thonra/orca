import { bookmarkWorkspaceKeys } from './bookmark-workspace-context'
import { useRef, useState, type RefObject } from 'react'
import { Bookmark, ChevronRight, Folder } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { BookmarkPage } from '../../../../shared/project/bookmarks/bookmark-contract'
import {
  bookmarkMatchesSearch,
  bookmarkSearchWords,
  informationForScope,
  scopedBookmarkPage
} from '../../../../shared/project/bookmarks/bookmark-information'
import { BookmarkSelect } from './BookmarkForms'
import { BookmarkLinkRow } from './BookmarkLinkRow'
import { BookmarkSearchInput } from './BookmarkSearchInput'
import { browserBookmarkScopes } from './bookmark-browser-scopes'
import { loadBookmarkLibrary, openGlobalBookmarks, useBookmarkState } from './bookmark-state'

const GLOBAL = 'global'
const ALL = 'all'
const UNFILED = 'unfiled'

type BookmarkResult = {
  id: string
  page: BookmarkPage
  folder?: string
  source?: string
}

type BookmarkSource = ReturnType<typeof browserBookmarkScopes>[number]

export function BrowserBookmarksButton(): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const manageAfterClose = useRef(false)
  const openedPage = useRef(false)
  if (!window.api?.bookmarks) {
    return null
  }
  const label = t('bookmarks.browse', 'Browse bookmarks')
  const libraryLabel = t('bookmarks.library', 'Global Bookmarks')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              ref={trigger}
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              aria-label={label}
            >
              <Bookmark aria-hidden="true" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label={libraryLabel}
        align="end"
        sideOffset={6}
        collisionPadding={8}
        className="flex max-h-(--radix-popover-content-available-height) w-84 max-w-(--radix-popover-content-available-width) flex-col"
        onOpenAutoFocus={(event) => {
          if (search.current) {
            event.preventDefault()
            search.current.focus()
          }
        }}
        onCloseAutoFocus={(event) => {
          if (manageAfterClose.current) {
            manageAfterClose.current = false
            event.preventDefault()
            trigger.current?.focus()
            queueMicrotask(openGlobalBookmarks)
          } else if (openedPage.current) {
            openedPage.current = false
            event.preventDefault()
          }
        }}
      >
        <BrowserBookmarks
          search={search}
          libraryLabel={libraryLabel}
          onManage={() => {
            manageAfterClose.current = true
            setOpen(false)
          }}
          onOpened={() => {
            openedPage.current = true
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function BrowserBookmarks({
  search,
  libraryLabel,
  onManage,
  onOpened
}: {
  search: RefObject<HTMLInputElement | null>
  libraryLabel: string
  onManage: () => void
  onOpened: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const library = useBookmarkState((state) => state.library)
  const error = useBookmarkState((state) => state.error)
  const scopesKey = useAppStoreFields(bookmarkWorkspaceKeys, (state) =>
    JSON.stringify(browserBookmarkScopes(state))
  )
  const scopes: BookmarkSource[] = JSON.parse(scopesKey)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [folderId, setFolderId] = useState(ALL)
  const results = useRef<HTMLUListElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const unfiled = t('bookmarks.unfiled', 'Unfiled')
  const all = t('bookmarks.all', 'All bookmarks')
  const folderNames = new Map(library?.folders.map(({ id, name }) => [id, name]))
  const globalPages = library?.bookmarks ?? []
  const globalResults: BookmarkResult[] = globalPages.toReversed().map((page) => ({
    id: page.id,
    page,
    folder: page.folderId ? folderNames.get(page.folderId) : unfiled
  }))
  const groups = scopes.map(({ scope, name }) => {
    const duplicate = scopes.some(
      (s) => s.scope.kind === scope.kind && s.scope.id !== scope.id && s.name === name
    )
    const disambiguated = duplicate ? `${name} · ${scope.id.slice(-8)}` : name
    const label =
      scope.kind === 'group'
        ? t('bookmarks.groupLabel', 'Group · {{name}}', { name: disambiguated })
        : t('bookmarks.projectLabel', 'Project · {{name}}', { name: disambiguated })
    const info = library && informationForScope(library, scope)
    const pages =
      info && library
        ? info.links.flatMap((link): BookmarkResult[] => {
            const page = scopedBookmarkPage(library, link)
            if (!page) {
              return []
            }
            const global =
              link.kind === 'reference'
                ? globalPages.find((entry) => entry.id === link.bookmarkId)
                : undefined
            return [
              {
                id: link.id,
                page,
                source: global ? libraryLabel : undefined,
                folder: global
                  ? global.folderId
                    ? folderNames.get(global.folderId)
                    : unfiled
                  : undefined
              }
            ]
          })
        : []
    return { id: `${scope.kind}:${scope.id}`, label, pages }
  })
  const words = bookmarkSearchWords(query)
  const searching = words.length > 0
  const searchResults = searching
    ? [{ id: GLOBAL, label: libraryLabel, pages: globalResults }, ...groups].flatMap(
        ({ id, label, pages }) =>
          pages
            .filter((entry) =>
              bookmarkMatchesSearch(entry.page, words, [
                label,
                entry.folder ?? '',
                entry.source ?? ''
              ])
            )
            .map((entry) => ({
              ...entry,
              id: `${id}:${entry.id}`,
              source: entry.folder ? `${label} · ${entry.folder}` : label
            }))
      )
    : []
  const activeFolder = folderNames.has(folderId) || folderId === UNFILED ? folderId : ALL
  const globalSelection =
    activeFolder === ALL
      ? globalResults
      : globalResults.filter(
          ({ page }) => 'folderId' in page && (page.folderId ?? UNFILED) === activeFolder
        )

  function renderList(pages: BookmarkResult[], label: string, empty: string): React.JSX.Element {
    return pages.length ? (
      <ul ref={results} aria-label={label}>
        {pages.map(({ id, page, source }) => (
          <BookmarkLinkRow
            key={id}
            page={page}
            source={source}
            variant="tree"
            onOpened={onOpened}
          />
        ))}
      </ul>
    ) : (
      <p className="px-2 py-2 text-xs text-muted-foreground">{empty}</p>
    )
  }

  function scopeRow(
    id: string,
    label: string,
    content: () => React.JSX.Element
  ): React.JSX.Element {
    const open = expanded === id
    return (
      <div key={id}>
        <Button
          type="button"
          variant="ghost-inset"
          size="tree-row"
          className="w-full min-w-0 justify-start"
          aria-expanded={open}
          title={label}
          onClick={() => setExpanded(open ? null : id)}
        >
          <ChevronRight aria-hidden="true" className={cn('size-3', open && 'rotate-90')} />
          <Folder aria-hidden="true" className="size-3 text-muted-foreground" />
          <span className="truncate">{label}</span>
        </Button>
        {open ? <div className="ms-3 border-s border-border ps-1">{content()}</div> : null}
      </div>
    )
  }

  const empty = t('bookmarks.emptyLibrary', 'No bookmarks here yet.')
  return (
    <>
      <div className="grid shrink-0 gap-2 border-b border-border p-2">
        <div className="flex flex-wrap items-center justify-between gap-1 px-1">
          <h2 className="text-xs font-semibold">{libraryLabel}</h2>
          <Button variant="ghost" size="toolbar" onClick={onManage}>
            {t('bookmarks.manageAll', 'Manage all')}
          </Button>
        </div>
        <BookmarkSearchInput
          inputRef={search}
          resultsRef={results}
          query={query}
          compact
          onChange={(value) => {
            setQuery(value)
            if (body.current) {
              body.current.scrollTop = 0
            }
          }}
        />
      </div>
      <div ref={body} className="scrollbar-sleek max-h-72 min-h-0 overflow-y-auto p-1">
        {error ? (
          <div className="grid justify-items-start gap-1 p-2">
            <p role="alert" className="text-xs text-destructive">
              {t('bookmarks.readFailed', 'The bookmark library could not be read.')}
            </p>
            <Button size="xs" variant="outline" onClick={() => void loadBookmarkLibrary()}>
              {t('bookmarks.retry', 'Retry')}
            </Button>
          </div>
        ) : null}
        {library &&
          (searching ? (
            renderList(
              searchResults,
              t('bookmarks.searchResults', 'Search results'),
              t('bookmarks.noMatches', 'No matching bookmarks.')
            )
          ) : (
            <>
              {scopeRow(GLOBAL, libraryLabel, () => (
                <>
                  <div className="p-1">
                    <BookmarkSelect
                      label={t('bookmarks.folders', 'Bookmark folders')}
                      value={activeFolder}
                      size="xs"
                      choices={[
                        { value: ALL, label: all },
                        { value: UNFILED, label: unfiled },
                        ...library.folders.map(({ id, name }) => ({ value: id, label: name }))
                      ]}
                      onChange={setFolderId}
                    />
                  </div>
                  {renderList(globalSelection, libraryLabel, empty)}
                </>
              ))}
              {groups.map(({ id, label, pages }) =>
                scopeRow(id, label, () => renderList(pages, label, empty))
              )}
            </>
          ))}
      </div>
    </>
  )
}
