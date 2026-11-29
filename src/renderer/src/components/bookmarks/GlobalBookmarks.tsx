import { useId, useRef, useState, type ReactNode } from 'react'
import { BookmarkPlus, FolderPlus, Pencil, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'
import { SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { searchGlobalBookmarks } from '../../../../shared/project/bookmarks/bookmark-information'
import type {
  BookmarkLibrary,
  GlobalBookmark
} from '../../../../shared/project/bookmarks/bookmark-contract'
import { changeBookmarkLibrary } from './bookmark-state'
import {
  BookmarkField,
  BookmarkForm,
  BookmarkPageFields,
  BookmarkSelect,
  bookmarkField,
  bookmarkPageFields,
  cancelActiveBookmarkEditor
} from './BookmarkForms'
import { BookmarkLinkRow } from './BookmarkLinkRow'

const ALL = 'all'
const UNFILED = 'unfiled'
const RECENT_LIMIT = 6

type Editor = { kind: 'bookmark'; page?: GlobalBookmark } | { kind: 'folder'; id?: string }

export function GlobalBookmarks({
  library,
  readError
}: {
  library: BookmarkLibrary | null
  readError: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const foldersId = useId()
  const headingId = useId()
  const searchInput = useRef<HTMLInputElement>(null)
  const resultsList = useRef<HTMLUListElement>(null)
  const resultsPane = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const [folderId, setFolderId] = useState(ALL)
  const [editor, setEditor] = useState<Editor | null>(null)
  const folder = library?.folders.find((entry) => entry.id === folderId)
  const filter = folder?.id ?? (folderId === UNFILED ? UNFILED : ALL)
  const unfiled = t('bookmarks.unfiled', 'Unfiled')
  const all = t('bookmarks.all', 'All bookmarks')
  const folderNames = new Map<string | null, string>([[null, unfiled]])
  for (const entry of library?.folders ?? []) {
    folderNames.set(entry.id, entry.name)
  }
  const folderChoices = [
    { value: UNFILED, label: unfiled },
    ...(library?.folders ?? []).map((entry) => ({ value: entry.id, label: entry.name }))
  ]

  const searching = query.trim() !== ''
  const recent = !expanded && !searching
  // The v1 library appends new bookmarks and keeps edits in place.
  const bookmarks = library?.bookmarks ?? []
  const pages =
    searching && library
      ? searchGlobalBookmarks(library, query, folderNames)
      : recent
        ? bookmarks.slice(-RECENT_LIMIT).toReversed()
        : bookmarks.filter((page) => filter === ALL || (page.folderId ?? UNFILED) === filter)
  const counts = new Map<string, number>()
  if (expanded) {
    for (const page of bookmarks) {
      const key = page.folderId ?? UNFILED
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  const heading = searching
    ? t('bookmarks.searchResults', 'Search results')
    : recent
      ? t('bookmarks.recentlySaved', 'Recently saved')
      : (folder?.name ?? (filter === UNFILED ? unfiled : all))
  const editedFolder =
    editor?.kind === 'folder' && editor.id ? folderNames.get(editor.id) : undefined

  function resetScroll(): void {
    if (resultsPane.current) {
      resultsPane.current.scrollTop = 0
    }
  }

  return (
    <SheetContent
      side="floating"
      className={cn('@container/bookmarks', expanded ? 'max-w-2xl' : 'max-w-md')}
      onOpenAutoFocus={(event) => {
        const active = document.activeElement
        opener.current = active instanceof HTMLElement ? active : null
        if (searchInput.current) {
          event.preventDefault()
          searchInput.current.focus()
        }
      }}
      onCloseAutoFocus={(event) => {
        if (opener.current?.isConnected) {
          event.preventDefault()
          opener.current.focus()
        }
      }}
      onEscapeKeyDown={cancelActiveBookmarkEditor}
    >
      <div className="shrink-0 border-b border-border">
        <SheetHeader>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pe-7">
            <SheetTitle>{t('bookmarks.library', 'Global Bookmarks')}</SheetTitle>
            <Button
              size="toolbar"
              variant={expanded ? 'ghost' : 'outline'}
              aria-controls={expanded ? foldersId : undefined}
              aria-expanded={expanded}
              onClick={() => {
                setExpanded(!expanded)
                setFolderId(ALL)
                setEditor(null)
                resetScroll()
              }}
            >
              {expanded
                ? t('bookmarks.collapseManagement', 'Collapse management')
                : t('bookmarks.manageAll', 'Manage all')}
            </Button>
          </div>
          <SheetDescription className="sr-only">
            {t('bookmarks.librarySummary', 'Saved pages and folders for this Orca profile.')}
          </SheetDescription>
          <div className="relative">
            <Search className="pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInput}
              type="search"
              inset="leadingIcon"
              aria-label={t('bookmarks.search', 'Search bookmarks')}
              placeholder={t('bookmarks.globalSearchPlaceholder', 'Search title, URL, or folder')}
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value)
                resetScroll()
              }}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
                  const firstResult = resultsList.current?.querySelector('button')
                  if (firstResult) {
                    event.preventDefault()
                    firstResult.focus()
                  }
                }
              }}
            />
          </div>
        </SheetHeader>
      </div>
      {readError}
      {library ? (
        <div
          className={cn(
            'grid min-h-0',
            expanded &&
              'grid-rows-[auto_minmax(0,1fr)] @min-[37rem]/bookmarks:grid-cols-[minmax(9rem,28%)_minmax(0,1fr)] @min-[37rem]/bookmarks:grid-rows-1'
          )}
        >
          {expanded ? (
            <nav
              id={foldersId}
              aria-label={t('bookmarks.folders', 'Bookmark folders')}
              className="flex min-h-0 min-w-0 gap-1 overflow-auto scrollbar-sleek border-b border-border bg-muted/40 p-2 @min-[37rem]/bookmarks:flex-col @min-[37rem]/bookmarks:border-e @min-[37rem]/bookmarks:border-b-0"
            >
              {[{ value: ALL, label: all }, ...folderChoices].map(({ value, label }) => (
                <Toggle
                  key={value}
                  size="xs"
                  className="max-w-40 min-w-0 shrink-0 justify-between @min-[37rem]/bookmarks:max-w-none"
                  pressed={!searching && filter === value}
                  data-current={!searching && filter === value}
                  title={label}
                  onPressedChange={() => {
                    setFolderId(value)
                    setQuery('')
                    setEditor(null)
                    resetScroll()
                  }}
                >
                  <span className="truncate">{label}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {value === ALL ? bookmarks.length : (counts.get(value) ?? 0)}
                  </span>
                </Toggle>
              ))}
            </nav>
          ) : null}
          <section
            aria-labelledby={headingId}
            className="flex min-h-0 min-w-0 flex-col overflow-hidden"
          >
            <div className="flex shrink-0 items-baseline justify-between gap-2 px-4 pt-3 pb-1">
              <h2 id={headingId} className="min-w-0 truncate text-sm font-semibold" title={heading}>
                {heading}
              </h2>
              <span
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
                aria-live="polite"
              >
                {pages.length}
              </span>
            </div>
            <div
              ref={resultsPane}
              className="max-h-96 min-h-0 overflow-y-auto scrollbar-sleek px-2 pb-2"
            >
              {expanded ? (
                <div className="flex flex-wrap items-center gap-1 px-2 py-1">
                  <Button
                    size="toolbar"
                    variant="outline"
                    onClick={() => setEditor({ kind: 'bookmark' })}
                  >
                    <BookmarkPlus />
                    {t('bookmarks.add', 'Add bookmark')}
                  </Button>
                  <Button
                    size="toolbar"
                    variant="ghost"
                    onClick={() => setEditor({ kind: 'folder' })}
                  >
                    <FolderPlus />
                    {t('bookmarks.newFolder', 'New folder')}
                  </Button>
                  {folder && !searching ? (
                    <>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t('bookmarks.renameFolder', 'Rename folder')}
                        aria-label={t('bookmarks.renameFolder', 'Rename folder')}
                        onClick={() => setEditor({ kind: 'folder', id: folder.id })}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        title={t('bookmarks.removeFolder', 'Remove folder (keeps bookmarks)')}
                        aria-label={t('bookmarks.removeFolder', 'Remove folder (keeps bookmarks)')}
                        onClick={() => {
                          void changeBookmarkLibrary({ type: 'deleteFolder', id: folder.id }).catch(
                            (error: Error) => toast.error(error.message)
                          )
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : null}
              {editor?.kind === 'folder' ? (
                <BookmarkForm
                  key={editor.id ?? 'new-folder'}
                  onCancel={() => setEditor(null)}
                  onSave={async (data) => {
                    await changeBookmarkLibrary({
                      type: 'saveFolder',
                      name: bookmarkField(data, 'name'),
                      ...(editor.id ? { id: editor.id } : {})
                    })
                    setEditor(null)
                  }}
                >
                  <BookmarkField
                    label={t('bookmarks.folderName', 'Folder name')}
                    name="name"
                    defaultValue={editedFolder}
                    maxLength={256}
                    required
                  />
                </BookmarkForm>
              ) : null}
              {editor?.kind === 'bookmark' ? (
                <GlobalBookmarkEditor
                  key={editor.page?.id ?? 'new-bookmark'}
                  page={editor.page}
                  folderId={folder?.id ?? null}
                  choices={folderChoices}
                  onClose={() => setEditor(null)}
                />
              ) : null}
              {pages.length === 0 ? (
                <p className="px-2 py-2 text-sm text-muted-foreground">
                  {searching
                    ? t('bookmarks.noMatches', 'No matching bookmarks.')
                    : t('bookmarks.emptyLibrary', 'No bookmarks here yet.')}
                </p>
              ) : (
                <ul ref={resultsList} aria-labelledby={headingId}>
                  {pages.map((page) => (
                    <BookmarkLinkRow
                      key={page.id}
                      page={page}
                      compact
                      source={searching ? folderNames.get(page.folderId) : undefined}
                      onEdit={() => setEditor({ kind: 'bookmark', page })}
                      onRemove={() => changeBookmarkLibrary({ type: 'deleteGlobal', id: page.id })}
                      removeLabel={t(
                        'bookmarks.deleteShared',
                        'Delete bookmark and its references'
                      )}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </SheetContent>
  )
}

function GlobalBookmarkEditor({
  page,
  folderId,
  choices,
  onClose
}: {
  page?: GlobalBookmark
  folderId: string | null
  choices: { value: string; label: string }[]
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [selected, setSelected] = useState((page ? page.folderId : folderId) ?? UNFILED)
  return (
    <BookmarkForm
      onCancel={onClose}
      onSave={async (data) => {
        await changeBookmarkLibrary({
          type: 'saveGlobal',
          page: bookmarkPageFields(data),
          folderId: selected === UNFILED ? null : selected,
          ...(page ? { id: page.id } : {})
        })
        onClose()
      }}
    >
      <BookmarkPageFields page={page} />
      <BookmarkSelect
        label={t('bookmarks.bookmarkFolder', 'Bookmark folder')}
        value={selected}
        choices={choices}
        onChange={setSelected}
      />
    </BookmarkForm>
  )
}
