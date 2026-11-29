import { defineMethod } from '../../core'
import { getRuntimeDesktopSurface } from '../../../construction/runtime-desktop-surface'
import {
  chromeCaptureMessageSchema,
  type BookmarkScope,
  type ChromeCaptureResult
} from '../../../../../shared/project/bookmarks/bookmark-contract'
import { saveChromeBookmark } from '../../../../bookmarks/bookmark-service'

async function chromeBookmarkCatalog(windowId: number) {
  const reply = await getRuntimeDesktopSurface().requestRenderer<{
    requestId: string
    scopes?: { target: BookmarkScope; label: string }[]
    error?: string
  }>(windowId, {
    channel: 'bookmarks:catalog',
    replyChannel: 'bookmarks:catalogReply',
    payload: {},
    timeoutMs: 4000,
    timeoutMessage: 'The Orca workspace list did not respond. Reopen Send to Orca.'
  })
  if (!reply.scopes) {
    throw new Error(reply.error ?? 'Orca could not list bookmark destinations.')
  }
  return reply.scopes
}

export const CHROME_BOOKMARK_CAPTURE_METHOD = defineMethod({
  name: 'browser.chromeCapture',
  permission: 'workspace',
  params: chromeCaptureMessageSchema,
  handler: async (
    params,
    { runtime, caller, callerScope, plugin }
  ): Promise<ChromeCaptureResult> => {
    if (caller?.kind !== 'local-cli' || callerScope?.kind !== 'owner' || plugin) {
      throw new Error('Chrome capture requires the local Orca desktop.')
    }

    const windowId = runtime.getAuthoritativeWindowId('Open the target Orca desktop and try again.')
    const desktop = getRuntimeDesktopSurface()
    if (!desktop.hasLiveRenderer(windowId)) {
      throw new Error('Open the target Orca desktop and try again.')
    }
    const store = runtime.requireStore()
    if (params.type === 'destinations') {
      return {
        destinations: [
          { target: { kind: 'open' }, label: 'Open in current workspace' },
          { target: { kind: 'global' }, label: 'Global Bookmarks' },
          ...(await chromeBookmarkCatalog(windowId))
        ]
      }
    }
    const destination = params.destination
    if (destination.kind === 'global') {
      return saveChromeBookmark(store, destination, params.page, 'Global Bookmarks')
    }
    if (destination.kind !== 'open') {
      const entry = (await chromeBookmarkCatalog(windowId)).find(
        ({ target }) => target.kind === destination.kind && target.id === destination.id
      )
      if (!entry) {
        throw new Error('This destination is unavailable. Choose a destination in Send to Orca.')
      }
      return saveChromeBookmark(store, destination, params.page, entry.label)
    }
    const reply = await desktop.requestRenderer<{
      requestId: string
      outcome?: 'opened' | 'reused'
      error?: string
    }>(windowId, {
      channel: 'bookmarks:open',
      replyChannel: 'bookmarks:openReply',
      payload: { url: params.page.url },
      timeoutMs: 10_000,
      timeoutMessage: 'Orca did not confirm the tab. Check the workspace before retrying.'
    })
    if (!reply.outcome) {
      throw new Error(reply.error ?? 'Orca could not open the page. Select a workspace and retry.')
    }
    return { outcome: reply.outcome, label: 'current workspace' }
  }
})
