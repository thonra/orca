import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Store } from '../persistence/loading-store/store'
import { isFullTrustRendererSender } from '../ipc/renderer-requests/main-renderer-sender-trust'
import { bookmarkLibraryFor, updateBookmarkLibrary } from './bookmark-service'
import { bookmarkMutationSchema } from '../../shared/project/bookmarks/bookmark-contract'

export function registerBookmarkIpcHandlers(currentStore: () => Store | null): void {
  function requireStore(event: IpcMainInvokeEvent): Store {
    if (!isFullTrustRendererSender(event.sender)) {
      throw new Error('Bookmark library requires an Orca desktop window.')
    }
    const store = currentStore()
    if (!store) {
      throw new Error('The Orca profile is still opening. Try again in a moment.')
    }
    return store
  }

  ipcMain.handle('bookmarks:list', (event) => bookmarkLibraryFor(requireStore(event)).read())
  ipcMain.handle('bookmarks:mutate', (event, input: unknown) =>
    updateBookmarkLibrary(requireStore(event), bookmarkMutationSchema.parse(input))
  )
}
