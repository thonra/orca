import { create } from 'zustand'
import type {
  BookmarkLibrary,
  BookmarkMutation,
  BookmarkScope
} from '../../../../shared/project/bookmarks/bookmark-contract'

type Panel = { kind: 'global' } | { kind: 'info'; scope: BookmarkScope; name: string }

export const useBookmarkState = create<{
  panel: Panel | null
  library: BookmarkLibrary | null
  error: string | null
}>(() => ({ panel: null, library: null, error: null }))

export function openGlobalBookmarks(): void {
  useBookmarkState.setState({ panel: { kind: 'global' } })
}

export function openBookmarkInformation(scope: BookmarkScope, name: string): void {
  useBookmarkState.setState({ panel: { kind: 'info', scope, name } })
}

export function closeBookmarkPanel(): void {
  useBookmarkState.setState({ panel: null })
}

let revision = 0
export async function loadBookmarkLibrary(): Promise<void> {
  const api = window.api.bookmarks
  if (!api) {
    return
  }
  const request = ++revision
  try {
    const library = await api.list()
    if (request === revision) {
      useBookmarkState.setState({ library, error: null })
    }
  } catch (error) {
    if (request === revision) {
      useBookmarkState.setState({
        error: error instanceof Error ? error.message : 'The bookmark library could not be read.'
      })
    }
  }
}

export async function changeBookmarkLibrary(mutation: BookmarkMutation): Promise<void> {
  const api = window.api.bookmarks
  if (!api) {
    throw new Error('Bookmarks are available in the Orca desktop.')
  }
  const request = ++revision
  const library = await api.mutate(mutation)
  if (request === revision) {
    useBookmarkState.setState({ library, error: null })
  }
}
