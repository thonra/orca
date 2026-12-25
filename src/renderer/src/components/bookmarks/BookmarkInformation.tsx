import { useState } from 'react'
import { Hash, Link2, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SettingsSearchableSelect } from '@/components/settings/form-controls/SettingsSearchableSelect'
import { useTranslate } from '@/i18n/use-translate'
import type {
  BookmarkInformation as Information,
  BookmarkLibrary,
  BookmarkScope
} from '../../../../shared/project/bookmarks/bookmark-contract'
import {
  informationForScope,
  isBookmarkReviewed,
  scopedBookmarkPage
} from '../../../../shared/project/bookmarks/bookmark-information'
import { BookmarkEarlierDescriptions } from './BookmarkEarlierDescriptions'
import {
  BookmarkEditorField,
  BookmarkField,
  BookmarkForm,
  BookmarkPageFields,
  bookmarkField,
  bookmarkPageFields
} from './BookmarkForms'
import { BookmarkLinkRow } from './BookmarkLinkRow'
import { changeBookmarkLibrary } from './bookmark-state'

type Editor =
  | { type: 'page'; entry?: Extract<Information['links'][number], { kind: 'page' }> }
  | { type: 'reference'; entry?: Extract<Information['links'][number], { kind: 'reference' }> }
  | { type: 'slack'; entry?: Information['slack'][number] }

export function BookmarkInformation({
  library,
  scope
}: {
  library: BookmarkLibrary
  scope: BookmarkScope
}): React.JSX.Element {
  const t = useTranslate()
  const info = informationForScope(library, scope)
  const description = info?.description ?? ''
  const [editingDescription, setEditingDescription] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const section =
    scope.kind === 'group' ? t('bookmarks.group', 'Group') : t('bookmarks.project', 'Project')

  return (
    <div className="grid gap-6">
      <section className="grid gap-2">
        <h3 className="text-sm font-semibold">{t('bookmarks.description', 'Description')}</h3>
        {editingDescription ? (
          <BookmarkForm
            onCancel={() => setEditingDescription(false)}
            onSave={async (data) => {
              await changeBookmarkLibrary({
                type: 'describe',
                scope,
                description: bookmarkField(data, 'description')
              })
              setEditingDescription(false)
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="bookmark-info-description">
                {t('bookmarks.description', 'Description')}
              </Label>
              <Textarea
                id="bookmark-info-description"
                name="description"
                defaultValue={description}
                rows={3}
                maxLength={800}
              />
            </div>
          </BookmarkForm>
        ) : (
          <>
            {description ? (
              <p className="whitespace-pre-wrap break-words text-sm">{description}</p>
            ) : null}
            <Button
              className="justify-self-start"
              size="sm"
              variant="outline"
              onClick={() => setEditingDescription(true)}
            >
              {description
                ? t('bookmarks.editDescription', 'Edit description')
                : t('bookmarks.addDescription', 'Add description')}
            </Button>
          </>
        )}
        <BookmarkEarlierDescriptions library={library} scope={scope} />
      </section>
      <section className="grid min-w-0 gap-2.5 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('bookmarks.links', 'Links')}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="toolbar" variant="outline" onClick={() => setEditor({ type: 'page' })}>
              <Plus className="size-4" />
              {t('bookmarks.addLink', 'Add link')}
            </Button>
            <Button
              size="toolbar"
              variant="ghost"
              disabled={!library.bookmarks.length}
              onClick={() => setEditor({ type: 'reference' })}
            >
              <Link2 className="size-4" />
              {t('bookmarks.addReference', 'Add from Global Bookmarks')}
            </Button>
          </div>
        </div>
        {editor?.type === 'page' ? (
          <PageEditor
            key={editor.entry?.id ?? 'new'}
            scope={scope}
            entry={editor.entry}
            onClose={() => setEditor(null)}
          />
        ) : null}
        {editor?.type === 'reference' ? (
          <ReferenceEditor
            key={editor.entry?.id ?? 'new'}
            library={library}
            scope={scope}
            entry={editor.entry}
            onClose={() => setEditor(null)}
          />
        ) : null}
        <ul
          aria-label={t('bookmarks.links', 'Links')}
          className="divide-y divide-border rounded-lg border border-border bg-card/50 empty:hidden"
        >
          {info?.links.map((link) => {
            const page = scopedBookmarkPage(library, link)
            return page ? (
              <BookmarkLinkRow
                key={link.id}
                page={page}
                linked={link.kind === 'reference'}
                purpose={link.purpose}
                source={
                  link.kind === 'reference'
                    ? t('bookmarks.library', 'Global Bookmarks')
                    : t('bookmarks.scopeOnly', '{{scope}} only', { scope: section })
                }
                agentContext={{
                  included: isBookmarkReviewed(link, page),
                  update: (review) =>
                    changeBookmarkLibrary({
                      type: 'reviewLink',
                      scope,
                      id: link.id,
                      review
                    })
                }}
                onEdit={() =>
                  link.kind === 'page'
                    ? setEditor({ type: 'page', entry: link })
                    : setEditor({ type: 'reference', entry: link })
                }
                onRemove={() => changeBookmarkLibrary({ type: 'deleteLink', scope, id: link.id })}
                removeLabel={t('bookmarks.removeFromInfo', 'Remove from Info')}
              />
            ) : null
          })}
        </ul>
      </section>
      <section className="grid gap-2 border-t border-border pt-4">
        <h3 className="text-sm font-semibold">{t('bookmarks.slack', 'Slack channels')}</h3>
        <Button
          className="justify-self-start"
          size="sm"
          variant="outline"
          onClick={() => setEditor({ type: 'slack' })}
        >
          <Plus className="size-4" />
          {t('bookmarks.addSlack', 'Add channel')}
        </Button>
        {editor?.type === 'slack' ? (
          <SlackEditor
            key={editor.entry?.id ?? 'new'}
            scope={scope}
            entry={editor.entry}
            onClose={() => setEditor(null)}
          />
        ) : null}
        <ul className="divide-y divide-border">
          {info?.slack.map((entry) => (
            <li
              key={entry.id}
              className="flex min-w-0 items-start gap-2 rounded-md px-2 py-2 hover:bg-accent"
            >
              <Hash className="mt-1 size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <button
                  className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                  type="button"
                  onClick={() => setEditor({ type: 'slack', entry })}
                >
                  {entry.title}
                </button>
                <div className="truncate text-xs text-muted-foreground">{entry.channel}</div>
                {entry.purpose ? (
                  <div className="mt-1 break-words text-xs text-muted-foreground">
                    {entry.purpose}
                  </div>
                ) : null}
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t('bookmarks.removeSlack', 'Remove channel')}
                onClick={() =>
                  void changeBookmarkLibrary({ type: 'deleteSlack', scope, id: entry.id }).catch(
                    (error: Error) => toast.error(error.message)
                  )
                }
              >
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function PurposeField({
  purpose,
  optional = false
}: {
  purpose?: string
  optional?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <BookmarkField
      label={
        optional
          ? t('bookmarks.optionalPurpose', 'Purpose (optional)')
          : t('bookmarks.purpose', 'Purpose')
      }
      name="purpose"
      defaultValue={purpose}
      maxLength={240}
    />
  )
}

function PageEditor({
  scope,
  entry,
  onClose
}: {
  scope: BookmarkScope
  entry?: Extract<Information['links'][number], { kind: 'page' }>
  onClose: () => void
}): React.JSX.Element {
  return (
    <BookmarkForm
      compact
      onCancel={onClose}
      onSave={async (data) => {
        await changeBookmarkLibrary({
          type: 'savePage',
          scope,
          page: bookmarkPageFields(data),
          purpose: bookmarkField(data, 'purpose'),
          ...(entry ? { id: entry.id } : {})
        })
        onClose()
      }}
    >
      <BookmarkPageFields page={entry} />
      <PurposeField purpose={entry?.purpose} optional />
    </BookmarkForm>
  )
}

function ReferenceEditor({
  library,
  scope,
  entry,
  onClose
}: {
  library: BookmarkLibrary
  scope: BookmarkScope
  entry?: Extract<Information['links'][number], { kind: 'reference' }>
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [selected, setSelected] = useState(entry?.bookmarkId ?? '')
  const options = library.bookmarks.map((page) => ({
    value: page.id,
    label: page.title,
    detail: new URL(page.url).hostname,
    keywords: [page.url]
  }))
  const current = library.bookmarks.find((page) => page.id === selected)
  const choose = t('bookmarks.chooseBookmark', 'Choose bookmark')
  return (
    <BookmarkForm
      compact
      saveDisabled={!current}
      onCancel={onClose}
      onSave={async (data) => {
        await changeBookmarkLibrary({
          type: 'saveReference',
          scope,
          bookmarkId: selected,
          purpose: bookmarkField(data, 'purpose'),
          ...(entry ? { id: entry.id } : {})
        })
        onClose()
      }}
    >
      {entry && current ? (
        <BookmarkEditorField label={t('bookmarks.library', 'Global Bookmarks')}>
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-medium" title={current.title}>
              {current.title}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={current.url}>
              {new URL(current.url).hostname}
            </p>
          </div>
        </BookmarkEditorField>
      ) : (
        <BookmarkEditorField label={t('bookmarks.library', 'Global Bookmarks')}>
          <SettingsSearchableSelect
            ariaLabel={choose}
            placeholder={choose}
            searchPlaceholder={t('bookmarks.searchPlaceholder', 'Search by title or URL')}
            emptyText={t('bookmarks.noMatches', 'No matching bookmarks.')}
            value={selected}
            groups={[{ key: 'bookmarks', options }]}
            onValueChange={setSelected}
            fitValue
          />
        </BookmarkEditorField>
      )}
      <PurposeField purpose={entry?.purpose} optional />
    </BookmarkForm>
  )
}

function SlackEditor({
  scope,
  entry,
  onClose
}: {
  scope: BookmarkScope
  entry?: Information['slack'][number]
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <BookmarkForm
      onCancel={onClose}
      onSave={async (data) => {
        await changeBookmarkLibrary({
          type: 'saveSlack',
          scope,
          entry: {
            title: bookmarkField(data, 'title'),
            channel: bookmarkField(data, 'channel'),
            purpose: bookmarkField(data, 'purpose')
          },
          ...(entry ? { id: entry.id } : {})
        })
        onClose()
      }}
    >
      <BookmarkField
        label={t('bookmarks.channelTitle', 'Channel name')}
        name="title"
        defaultValue={entry?.title}
        maxLength={256}
        required
      />
      <BookmarkField
        label={t('bookmarks.channelAddress', 'Slack channel URL or ID')}
        name="channel"
        defaultValue={entry?.channel}
        maxLength={300}
        required
      />
      <PurposeField purpose={entry?.purpose} />
    </BookmarkForm>
  )
}
