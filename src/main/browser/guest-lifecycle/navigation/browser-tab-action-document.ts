import { randomUUID } from 'node:crypto'
import type { Session, WebContents } from 'electron'
import type { BrowserTabActionDocument } from '../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { redactBrowserMetadata } from '../../../../shared/browser/browser-metadata-redaction'
import { acquireElectronDebugger } from '../../cdp/debugger/electron-debugger-lease'
import { sendGuestCdpCommand } from '../../cdp/debugger/guest-cdp-command'
import { readCdpBrowserTabActionDocument } from '../../cdp/commands/browser-tab-action-document-cdp'

const partitionIds = new WeakMap<Session, string>()

export async function readBrowserTabActionDocument(
  guest: WebContents
): Promise<BrowserTabActionDocument | null> {
  if (guest.isDestroyed() || guest.isCrashed() || guest.isLoadingMainFrame()) {
    return null
  }
  const { release } = acquireElectronDebugger(guest)
  try {
    const url = guest.getURL()
    const partition = guest.session
    let partitionId = partitionIds.get(partition)
    if (!partitionId) {
      partitionId = randomUUID()
      partitionIds.set(partition, partitionId)
    }
    const document = await readCdpBrowserTabActionDocument(
      (method, params) => sendGuestCdpCommand(guest, method, params),
      guest.id,
      partitionId
    )
    if (
      !document ||
      guest.getURL() !== url ||
      guest.isLoadingMainFrame() ||
      document.committedUrl !== redactBrowserMetadata({ url }).url
    ) {
      return null
    }
    return document
  } finally {
    release()
  }
}
