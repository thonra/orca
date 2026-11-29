import { useState } from 'react'
import { BookmarkPlus, FolderPlus, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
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
  bookmarkPageFields
} from './BookmarkForms'
import { BookmarkLinkRow } from './BookmarkLinkRow'

const ALL = 'all'
const UNFILED = 'unfiled'

export function GlobalBookmarks({ library }: { library: BookmarkLibrary }): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [folderId, setFolderId] = useState(ALL)
  const [pageEditor, setPageEditor] = useState<GlobalBookmark | 'new' | null>(null)
  const [folderEditor, setFolderEditor] = useState<'add' | 'edit' | null>(null)
  const folder = library.folders.find((entry) => entry.id === folderId)
  const filter = folder ? folder.id : folderId === UNFILED ? UNFILED : ALL
  const pages = searchGlobalBookmarks(library, query).filter(
    (page) => filter === ALL || (page.folderId ?? UNFILED) === filter
  )
  const folderChoices = [
    { value: UNFILED, label: t('bookmarks.unfiled', 'Unfiled') },
    ...library.folders.map((entry) => ({ value: entry.id, label: entry.name }))
  ]
  const editedPage = pageEditor === 'new' ? undefined : (pageEditor ?? undefined)

  return (
    <div className="grid gap-4">
      <Input
        type="search"
        aria-label={t('bookmarks.search', 'Search bookmarks')}
        placeholder={t('bookmarks.searchPlaceholder', 'Search by title or URL')}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />
      <div className="flex items-center gap-2">
        <BookmarkSelect
          label={t('bookmarks.filterFolder', 'Filter by folder')}
          value={filter}
          onChange={setFolderId}
          choices={[{ value: ALL, label: t('bookmarks.all', 'All bookmarks') }, ...folderChoices]}
        />
        {folder ? (
          <>
            <Button
              size="icon-sm"
              variant="ghost"
              title={t('bookmarks.renameFolder', 'Rename folder')}
              aria-label={t('bookmarks.renameFolder', 'Rename folder')}
              onClick={() => setFolderEditor('edit')}
            >
              <Pencil className="size-4" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              title={t('bookmarks.removeFolder', 'Remove folder (keeps bookmarks)')}
              aria-label={t('bookmarks.removeFolder', 'Remove folder (keeps bookmarks)')}
              onClick={() => {
                void changeBookmarkLibrary({ type: 'deleteFolder', id: folder.id }).then(
                  () => setFolderId(ALL),
                  (error: Error) => toast.error(error.message)
                )
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setPageEditor('new')
            setFolderEditor(null)
          }}
        >
          <BookmarkPlus className="size-4" />
          {t('bookmarks.add', 'Add bookmark')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setFolderEditor('add')
            setPageEditor(null)
          }}
        >
          <FolderPlus className="size-4" />
          {t('bookmarks.newFolder', 'New folder')}
        </Button>
      </div>
      {folderEditor ? (
        <BookmarkForm
          key={folderEditor}
          onCancel={() => setFolderEditor(null)}
          onSave={async (data) => {
            await changeBookmarkLibrary({
              type: 'saveFolder',
              name: bookmarkField(data, 'name'),
              ...(folderEditor === 'edit' && folder ? { id: folder.id } : {})
            })
            setFolderEditor(null)
          }}
        >
          <BookmarkField
            label={t('bookmarks.folderName', 'Folder name')}
            name="name"
            defaultValue={folderEditor === 'edit' ? folder?.name : undefined}
            maxLength={256}
            required
          />
        </BookmarkForm>
      ) : null}
      {pageEditor ? (
        <GlobalBookmarkEditor
          key={editedPage?.id ?? 'new'}
          page={editedPage}
          folderId={folder?.id ?? null}
          choices={folderChoices}
          onClose={() => setPageEditor(null)}
        />
      ) : null}
      {pages.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query.trim()
            ? t('bookmarks.noMatches', 'No matching bookmarks.')
            : t('bookmarks.emptyLibrary', 'No bookmarks here yet.')}
        </p>
      ) : (
        <ul
          className="divide-y divide-border"
          aria-label={t('bookmarks.library', 'Global Bookmarks')}
        >
          {pages.map((page) => (
            <BookmarkLinkRow
              key={page.id}
              page={page}
              source={library.folders.find((entry) => entry.id === page.folderId)?.name}
              onEdit={() => {
                setPageEditor(page)
                setFolderEditor(null)
              }}
              onRemove={() => changeBookmarkLibrary({ type: 'deleteGlobal', id: page.id })}
              removeLabel={t('bookmarks.deleteShared', 'Delete bookmark and its references')}
            />
          ))}
        </ul>
      )}
    </div>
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
