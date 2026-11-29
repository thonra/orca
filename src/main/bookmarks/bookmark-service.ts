import { getRuntimeDesktopSurface } from '../runtime/construction/runtime-desktop-surface'
import { BookmarkLibraryStore } from './bookmark-library'
import type {
  BookmarkDestination,
  BookmarkLibrary,
  BookmarkMutation,
  BookmarkPage,
  ChromeCaptureResult
} from '../../shared/project/bookmarks/bookmark-contract'

const libraries = new Map<string, BookmarkLibraryStore>()

type ProfileStore = { getProfileStorageDirectory?(): string }

export function bookmarkLibraryFor(store: ProfileStore): BookmarkLibraryStore {
  const directory = store.getProfileStorageDirectory?.()
  if (!directory) {
    throw new Error('The Orca profile is unavailable.')
  }
  let library = libraries.get(directory)
  if (!library) {
    library = new BookmarkLibraryStore(directory)
    libraries.set(directory, library)
  }
  return library
}

export async function updateBookmarkLibrary(
  store: ProfileStore,
  mutation: BookmarkMutation
): Promise<BookmarkLibrary> {
  const library = await bookmarkLibraryFor(store).mutate(mutation)
  getRuntimeDesktopSurface().sendToRenderers?.('bookmarks:changed', library.revision)
  return library
}

export async function saveChromeBookmark(
  store: ProfileStore,
  destination: BookmarkDestination,
  page: BookmarkPage,
  label: string
): Promise<ChromeCaptureResult> {
  const library = bookmarkLibraryFor(store)
  const outcome = await library.capture(destination, page)
  if (outcome === 'saved') {
    getRuntimeDesktopSurface().sendToRenderers?.('bookmarks:changed', library.committedRevision)
  }
  return { outcome, label }
}
