import { randomUUID } from 'node:crypto'
import type { Session, WebContents } from 'electron'
import { z } from 'zod'
import {
  BROWSER_TAB_ACTION_TEXT_LIMIT,
  browserTabActionDocumentSchema,
  type BrowserTabActionDocument
} from '../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { redactBrowserMetadata } from '../../../../shared/browser/browser-metadata-redaction'
import { redactSecretLike } from '../../../../shared/crash-reporting/crash-report-redaction'
import { acquireElectronDebugger } from '../../cdp/debugger/electron-debugger-lease'
import { sendGuestCdpCommand } from '../../cdp/debugger/guest-cdp-command'

const partitionIds = new WeakMap<Session, string>()
const frameTree = z.object({
  frameTree: z.object({ frame: z.object({ id: z.string(), loaderId: z.string() }) })
})
const world = z.object({ executionContextId: z.number() })
const result = z.object({
  result: z.object({
    value: browserTabActionDocumentSchema.pick({
      text: true,
      textCompleteness: true,
      inputState: true
    })
  })
})

// An isolated world keeps page scripts from replacing the native DOM getters used here.
// Custom controls, frames and editable regions vary in how they hold state, so preserve them.
const DOCUMENT_SCRIPT = `(() => {
  const blocked = 'script, style, noscript, template, form, input, textarea, select, [contenteditable], [role="textbox"]';
  const uncertain = document.querySelector('iframe, frame, object, embed, [contenteditable], [role="textbox"]');
  let inputState = uncertain ? 'unknown' : 'clear';
  for (const input of document.querySelectorAll('input, textarea, select')) {
    if (input.type === 'hidden' || input.type === 'submit' || input.type === 'button' || input.type === 'reset') continue;
    const edited = input instanceof HTMLSelectElement
      ? Array.from(input.options).some(option => option.selected !== option.defaultSelected)
      : input.type === 'checkbox' || input.type === 'radio'
        ? input.checked !== input.defaultChecked
        : input.type === 'file'
          ? input.files.length > 0
          : input.value !== input.defaultValue;
    if (edited) inputState = 'present';
  }
  if (!document.body || !['http:', 'https:'].includes(location.protocol)) {
    return { text: null, textCompleteness: 'unknown', inputState: 'unknown' };
  }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let text = '';
  let visited = 0;
  let node;
  while ((node = walk.nextNode()) && text.length <= ${BROWSER_TAB_ACTION_TEXT_LIMIT} && visited++ < 8_000) {
    const parent = node.parentElement;
    if (!parent || parent.closest(blocked) || !parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
    const chunk = node.textContent.slice(0, ${BROWSER_TAB_ACTION_TEXT_LIMIT} + 1).replace(/\\s+/g, ' ').trim();
    if (chunk) text += (text ? ' ' : '') + chunk;
  }
  const truncated = !!node || text.length > ${BROWSER_TAB_ACTION_TEXT_LIMIT};
  if (inputState === 'clear' && Array.from(document.querySelectorAll('*')).some(el => el.shadowRoot || el.localName.includes('-'))) {
    inputState = 'unknown';
  }
  return {
    text: text.slice(0, ${BROWSER_TAB_ACTION_TEXT_LIMIT}).trim() || null,
    textCompleteness: truncated ? 'truncated' : uncertain ? 'unknown' : 'complete',
    inputState
  };
})()`

export async function readBrowserTabActionDocument(
  guest: WebContents
): Promise<BrowserTabActionDocument | null> {
  if (guest.isDestroyed() || guest.isCrashed() || guest.isLoadingMainFrame()) {
    return null
  }
  const { release } = acquireElectronDebugger(guest)
  try {
    const url = guest.getURL()
    const { id, loaderId } = frameTree.parse(await sendGuestCdpCommand(guest, 'Page.getFrameTree'))
      .frameTree.frame
    const { executionContextId } = world.parse(
      await sendGuestCdpCommand(guest, 'Page.createIsolatedWorld', {
        frameId: id,
        worldName: 'orca-tab-actions'
      })
    )
    const { value } = result.parse(
      await sendGuestCdpCommand(guest, 'Runtime.evaluate', {
        expression: DOCUMENT_SCRIPT,
        contextId: executionContextId,
        returnByValue: true
      })
    ).result
    const after = frameTree.parse(await sendGuestCdpCommand(guest, 'Page.getFrameTree')).frameTree
      .frame
    if (
      !loaderId ||
      after.id !== id ||
      after.loaderId !== loaderId ||
      guest.getURL() !== url ||
      guest.isLoadingMainFrame()
    ) {
      return null
    }
    const partition = guest.session
    let partitionId = partitionIds.get(partition)
    if (!partitionId) {
      partitionId = randomUUID()
      partitionIds.set(partition, partitionId)
    }
    const text = value.text && redactSecretLike(value.text)
    return {
      ...value,
      text: text?.slice(0, BROWSER_TAB_ACTION_TEXT_LIMIT) || null,
      ...(text !== value.text ? { textCompleteness: 'unknown' } : {}),
      committedUrl: redactBrowserMetadata({ url }).url,
      documentRevision: JSON.stringify([guest.id, id, loaderId]),
      partitionId
    }
  } finally {
    release()
  }
}
