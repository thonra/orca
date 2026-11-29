import { create } from 'zustand'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import type {
  BookmarkLibrary,
  BookmarkMutation,
  BookmarkScope
} from '../../../../shared/project/bookmarks/bookmark-contract'

type Panel = { kind: 'global' } | { kind: 'info'; scope: BookmarkScope; name: string }
type BookmarkState = {
  panel: Panel | null
  library: BookmarkLibrary | null
  error: boolean
  checkingSnapshot: boolean
  pendingMutations: number
}

export const useBookmarkState = create<BookmarkState>(() => ({
  panel: null,
  library: null,
  error: false,
  checkingSnapshot: false,
  pendingMutations: 0
}))

export function openGlobalBookmarks(): void {
  useBookmarkState.setState({ panel: { kind: 'global' } })
}

export function openBookmarkInformation(scope: BookmarkScope, name: string): void {
  useBookmarkState.setState({ panel: { kind: 'info', scope, name } })
}

export function closeBookmarkPanel(): void {
  useBookmarkState.setState({ panel: null })
}

export function bookmarkLibraryForContext(state: BookmarkState): BookmarkLibrary | null {
  return state.checkingSnapshot || state.pendingMutations ? null : state.library
}

let minimumRevision = 0
let activeRead = 0

function acceptSnapshot(library: BookmarkLibrary): void {
  const revision = library.revision ?? 0
  if (revision < minimumRevision) {
    return
  }
  minimumRevision = revision
  // An acknowledged snapshot can satisfy a change notification before its read settles.
  activeRead++
  useBookmarkState.setState({ library, error: false, checkingSnapshot: false })
}

export async function loadBookmarkLibrary(): Promise<void> {
  const api = window.api?.bookmarks
  if (!api) {
    return
  }
  const request = ++activeRead
  useBookmarkState.setState({ checkingSnapshot: true })
  try {
    const library = await api.list()
    if (request === activeRead) {
      acceptSnapshot(library)
    }
  } catch (error) {
    console.error('[bookmarks] Could not read the bookmark library', error)
    if (request === activeRead) {
      useBookmarkState.setState({ library: null, error: true, checkingSnapshot: false })
    }
  }
}

export function observeBookmarkLibrary(): () => void {
  return (
    window.api?.bookmarks?.onChanged((revision) => {
      if (revision > minimumRevision) {
        minimumRevision = revision
        void loadBookmarkLibrary()
      }
    }) ?? (() => {})
  )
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
  useBookmarkState.setState(({ pendingMutations }) => ({ pendingMutations: pendingMutations + 1 }))
  try {
    acceptSnapshot(await api.mutate(mutation))
  } catch (error) {
    void loadBookmarkLibrary()
    throw error
  } finally {
    useBookmarkState.setState(({ pendingMutations }) => ({
      pendingMutations: pendingMutations - 1
    }))
  }
}
