import { ipcRenderer } from 'electron'
import type {
  BookmarkLibrary,
  BookmarkMutation,
  BookmarkScope
} from '../../../shared/project/bookmarks/bookmark-contract'

type OpenRequest = { requestId: string; url: string }

export const bookmarksApi = {
  list: (): Promise<BookmarkLibrary> => ipcRenderer.invoke('bookmarks:list'),
  mutate: (mutation: BookmarkMutation): Promise<BookmarkLibrary> =>
    ipcRenderer.invoke('bookmarks:mutate', mutation),
  onChanged: (callback: (revision: number) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, revision: number): void => callback(revision)
    ipcRenderer.on('bookmarks:changed', listener)
    return () => ipcRenderer.removeListener('bookmarks:changed', listener)
  },
  onCatalog: (callback: (requestId: string) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, request: { requestId: string }): void =>
      callback(request.requestId)
    ipcRenderer.on('bookmarks:catalog', listener)
    return () => ipcRenderer.removeListener('bookmarks:catalog', listener)
  },
  replyCatalog: (reply: {
    requestId: string
    scopes?: { target: BookmarkScope; label: string }[]
    error?: string
  }): void => {
    ipcRenderer.send('bookmarks:catalogReply', reply)
  },
  onOpen: (callback: (request: OpenRequest) => void): (() => void) => {
    const listener = (_: Electron.IpcRendererEvent, request: OpenRequest): void => callback(request)
    ipcRenderer.on('bookmarks:open', listener)
    return () => ipcRenderer.removeListener('bookmarks:open', listener)
  },
  replyOpen: (reply: {
    requestId: string
    outcome?: 'opened' | 'reused'
    error?: string
  }): void => {
    ipcRenderer.send('bookmarks:openReply', reply)
  }
}
