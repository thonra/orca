import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { workspaceBookmarkContext } from '../../shared/project/bookmarks/workspace-bookmark-context'
import { BookmarkLibraryStore } from './bookmark-library'

it('keeps link provenance and requires a current review per scope across a reload', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'bookmark-agent-review-'))
  const group = { kind: 'group', id: 'releases' } as const
  const project = { kind: 'project', id: 'app' } as const
  const page = { title: 'Chrome fixture', url: 'https://fixture.invalid/review' }
  const legacy = {
    kind: 'page',
    id: 'legacy',
    title: 'Legacy fixture',
    url: 'https://fixture.invalid/legacy',
    purpose: ''
  }
  const groupSource = [{ scope: group, name: 'Releases' }]
  const projectSource = [{ scope: project, name: 'App' }]
  try {
    await writeFile(
      join(directory, 'bookmarks-v1.json'),
      JSON.stringify({
        version: 1,
        folders: [],
        bookmarks: [],
        information: [{ scope: group, description: '', slack: [], links: [legacy] }]
      })
    )
    const store = new BookmarkLibraryStore(directory)
    await store.capture({ kind: 'global' }, page)
    const {
      bookmarks: [global]
    } = await store.read()
    const groupPurpose = 'Release process'
    await store.mutate({
      type: 'saveReference',
      scope: group,
      bookmarkId: global.id,
      purpose: groupPurpose
    })
    const shared = await store.mutate({
      type: 'saveReference',
      scope: project,
      bookmarkId: global.id,
      purpose: 'Deployment'
    })
    const groupLink = shared.information[0].links[1]
    expect(shared.bookmarks[0].origin).toBe('chrome')
    expect(workspaceBookmarkContext(shared, groupSource)).toBe('')
    expect(workspaceBookmarkContext(shared, projectSource)).toBe('')

    await store.mutate({
      type: 'reviewLink',
      scope: group,
      id: groupLink.id,
      review: { ...page, purpose: groupPurpose }
    })
    const reopened = new BookmarkLibraryStore(directory)
    const afterReview = await reopened.read()
    expect(workspaceBookmarkContext(afterReview, groupSource)).toContain(
      '"title":"Chrome fixture","url":"https://fixture.invalid/review","purpose":"Release process","source":"Global Bookmarks (shared reference)","origin":"chrome"'
    )
    expect(workspaceBookmarkContext(afterReview, groupSource)).not.toContain('Legacy fixture')
    expect(workspaceBookmarkContext(afterReview, projectSource)).toBe('')

    const changed = await reopened.mutate({
      type: 'saveGlobal',
      id: global.id,
      folderId: null,
      page: { ...page, title: 'Changed title' }
    })
    expect(changed.bookmarks[0]).toMatchObject({ title: 'Changed title', origin: 'chrome' })
    expect(workspaceBookmarkContext(changed, groupSource)).toBe('')
    await expect(
      reopened.mutate({
        type: 'reviewLink',
        scope: group,
        id: groupLink.id,
        review: { ...page, purpose: groupPurpose }
      })
    ).rejects.toThrow('The link changed')
    const undone = await reopened.mutate({
      type: 'saveGlobal',
      id: global.id,
      folderId: null,
      page
    })
    expect(workspaceBookmarkContext(undone, groupSource)).toBe('')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
