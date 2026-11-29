import { afterEach, expect, it, vi } from 'vitest'
import type { BookmarkLibrary } from '../../../../shared/project/bookmarks/bookmark-contract'
import {
  bookmarkLibraryForContext,
  changeBookmarkLibrary,
  loadBookmarkLibrary,
  observeBookmarkLibrary,
  useBookmarkState
} from './bookmark-state'

afterEach(() => vi.unstubAllGlobals())

it('keeps an older approval ineligible after a newer commit is acknowledged', async () => {
  const scope = { kind: 'group', id: 'fixture' } as const
  const review = { title: 'Reviewed page', url: 'https://fixture.invalid/page', purpose: '' }
  const link = { kind: 'page', id: 'link', ...review } as const
  const snapshot = (revision: number, agentReview?: typeof review): BookmarkLibrary => ({
    version: 1,
    revision,
    folders: [],
    bookmarks: [],
    information: [{ scope, description: '', slack: [], links: [{ ...link, agentReview }] }]
  })
  const reads = [
    Promise.withResolvers<BookmarkLibrary>(),
    Promise.withResolvers<BookmarkLibrary>(),
    Promise.withResolvers<BookmarkLibrary>()
  ]
  const acknowledged = Promise.withResolvers<BookmarkLibrary>()
  let notify: (revision: number) => void = () => {}
  const old = snapshot(1, review)
  useBookmarkState.setState({ library: old })
  vi.stubGlobal('window', {
    api: {
      bookmarks: {
        list: vi
          .fn()
          .mockReturnValueOnce(reads[0].promise)
          .mockReturnValueOnce(reads[1].promise)
          .mockReturnValueOnce(reads[2].promise),
        mutate: () => acknowledged.promise,
        onChanged: (callback: typeof notify) => {
          notify = callback
          return () => {}
        }
      }
    }
  })
  const dispose = observeBookmarkLibrary()
  const eligible = () => bookmarkLibraryForContext(useBookmarkState.getState())
  try {
    expect(eligible()?.information[0].links[0].agentReview).toEqual(review)
    const olderRead = loadBookmarkLibrary()
    const mutation = changeBookmarkLibrary({ type: 'reviewLink', scope, id: link.id, review: null })
    notify(2)
    expect(eligible()).toBeNull()
    acknowledged.resolve(snapshot(2))
    await mutation
    expect(eligible()?.revision).toBe(2)
    expect(eligible()?.information[0].links[0].agentReview).toBeUndefined()
    notify(3)
    notify(2)
    notify(3)
    reads[0].resolve(old)
    reads[1].resolve(snapshot(2))
    await olderRead
    expect(eligible()).toBeNull()
    reads[2].resolve(snapshot(3))
    await reads[2].promise
    expect(eligible()?.revision).toBe(3)
    expect(eligible()?.information[0].links[0].agentReview).toBeUndefined()
  } finally {
    dispose()
  }
})
