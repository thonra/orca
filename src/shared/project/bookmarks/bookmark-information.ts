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

export function searchGlobalBookmarks(
  library: BookmarkLibrary,
  query: string,
  folderNames?: ReadonlyMap<string | null, string>
) {
  const words = bookmarkSearchWords(query)
  return library.bookmarks.filter((page) =>
    bookmarkMatchesSearch(page, words, [folderNames?.get(page.folderId) ?? ''])
  )
}

export function bookmarkSearchWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

export function bookmarkMatchesSearch(
  page: BookmarkPage,
  words: readonly string[],
  labels: readonly string[]
): boolean {
  const text = [page.title, page.url, ...labels].join('\n').toLowerCase()
  return words.every((word) => text.includes(word))
}
