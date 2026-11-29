import { create } from 'zustand'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import type {
  BookmarkLibrary,
  BookmarkMutation,
  BookmarkScope
} from '../../../../shared/project/bookmarks/bookmark-contract'

type Panel = { kind: 'global' } | { kind: 'info'; scope: BookmarkScope; name: string }

export const useBookmarkState = create<{
  panel: Panel | null
  library: BookmarkLibrary | null
  error: boolean
}>(() => ({ panel: null, library: null, error: false }))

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
  const api = window.api?.bookmarks
  if (!api) {
    return
  }
  const request = ++revision
  try {
    const library = await api.list()
    if (request === revision) {
      useBookmarkState.setState({ library, error: false })
    }
  } catch (error) {
    console.error('[bookmarks] Could not read the bookmark library', error)
    if (request === revision) {
      useBookmarkState.setState({
        library: null,
        error: true
      })
    }
  }
}

export function observeBookmarkLibrary(): () => void {
  return window.api?.bookmarks?.onChanged(() => void loadBookmarkLibrary()) ?? (() => {})
}

export function loadBookmarkLibraryBeforeLaunchControls(): Promise<void> {
  // Keep optional context off the critical path if the IPC bridge never responds.
  return withTimeout(loadBookmarkLibrary(), 1000, undefined)
}

export async function changeBookmarkLibrary(mutation: BookmarkMutation): Promise<void> {
  const api = window.api?.bookmarks
  if (!api) {
    throw new Error('Bookmarks are available in the Orca desktop.')
  }
  const request = ++revision
  const library = await api.mutate(mutation)
  if (request === revision) {
    useBookmarkState.setState({ library, error: false })
  }
}
