import type {
  BookmarkInformation,
  BookmarkLibrary,
  BookmarkPage,
  BookmarkScope
} from './bookmark-contract'

export type ScopedBookmarkLink = BookmarkInformation['links'][number]

export function isBookmarkReviewed(
  link: ScopedBookmarkLink,
  page: BookmarkPage | undefined
): boolean {
  const review = link.agentReview
  return !!(
    review &&
    page &&
    review.title === page.title &&
    review.url === page.url &&
    review.purpose === link.purpose
  )
}

export const sameBookmarkScope = (left: BookmarkScope, right: BookmarkScope): boolean =>
  left.kind === right.kind && left.id === right.id

export function informationForScope(
  library: BookmarkLibrary,
  scope: BookmarkScope
): BookmarkInformation | undefined {
  return library.information.find((entry) => sameBookmarkScope(entry.scope, scope))
}

export function scopedBookmarkPage(
  library: BookmarkLibrary,
  link: BookmarkInformation['links'][number]
): BookmarkPage | undefined {
  return link.kind === 'page'
    ? link
    : library.bookmarks.find((bookmark) => bookmark.id === link.bookmarkId)
}

export function searchGlobalBookmarks(library: BookmarkLibrary, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/)
  return library.bookmarks.filter(({ title, url }) => {
    const haystack = `${title}\n${url}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}
