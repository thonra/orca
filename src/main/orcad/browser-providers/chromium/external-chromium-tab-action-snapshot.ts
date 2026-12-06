import { z } from 'zod'
import type { ExternalChromiumBrowserSession } from './external-chromium-browser-session'
import type { ExternalChromiumPageRecord } from './external-chromium-tab-projection'
import type { PageInputSession } from './external-chromium-page-input'
import { withExternalChromiumPageCdp } from './external-chromium-page-cdp'
import { readCdpBrowserTabActionDocument } from '../../../browser/cdp/commands/browser-tab-action-document-cdp'

export function readExternalChromiumTabActionSnapshot(
  session: PageInputSession,
  browser: ExternalChromiumBrowserSession,
  page: ExternalChromiumPageRecord
) {
  return withExternalChromiumPageCdp(session, browser, page.agentPageId, async (send, tab) => {
    const { targetInfo } = z
      .object({ targetInfo: z.object({ browserContextId: z.string().optional() }) })
      .parse(await send('Target.getTargetInfo', { targetId: tab.targetId }))
    return readCdpBrowserTabActionDocument(
      send,
      page.publicPageId,
      targetInfo.browserContextId ?? null
    )
  })
}
