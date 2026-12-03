import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import {
  BROWSER_TAB_ACTION_TEXT_LIMIT,
  browserTabActionDocumentSchema,
  type BrowserTabActionDocument
} from '../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { redactBrowserMetadata } from '../../../../shared/browser/browser-metadata-redaction'
import { redactSecretLike } from '../../../../shared/crash-reporting/crash-report-redaction'
import type { CdpCommandSender } from '../debugger/cdp-command-sender'

const frameTree = lazyZodSchema(() =>
  z.object({
    frameTree: z.object({
      frame: z.object({
        id: z.string(),
        loaderId: z.string(),
        url: z.string(),
        urlFragment: z.string().optional()
      })
    })
  })
)
const world = lazyZodSchema(() => z.object({ executionContextId: z.number() }))
const result = lazyZodSchema(() =>
  z.object({
    result: z.object({
      value: browserTabActionDocumentSchema.pick({
        text: true,
        textCompleteness: true,
        inputState: true
      })
    })
  })
)

// An isolated world keeps page scripts from replacing the native DOM getters used here.
// Custom controls, frames and editable regions vary in how they hold state, so preserve them.
const DOCUMENT_SCRIPT = `(() => {
  const blocked = 'script, style, noscript, template, form, input, textarea, select, [contenteditable], [role="textbox"]';
  const uncertain = document.querySelector('iframe, frame, object, embed, canvas, [contenteditable], [role="textbox"]');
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
  let clipped = false;
  let visited = 0;
  let node;
  while ((node = walk.nextNode()) && text.length <= ${BROWSER_TAB_ACTION_TEXT_LIMIT} && visited++ < 8_000) {
    const parent = node.parentElement;
    if (!parent || parent.closest(blocked) || !parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
    const source = node.textContent;
    if (source.length > ${BROWSER_TAB_ACTION_TEXT_LIMIT}) clipped = true;
    const chunk = source.slice(0, ${BROWSER_TAB_ACTION_TEXT_LIMIT} + 1).replace(/\\s+/g, ' ').trim();
    if (chunk) text += (text ? ' ' : '') + chunk;
  }
  const truncated = clipped || !!node || text.length > ${BROWSER_TAB_ACTION_TEXT_LIMIT};
  if (inputState === 'clear' && Array.from(document.querySelectorAll('*')).some(el => el.shadowRoot || el.localName.includes('-'))) {
    inputState = 'unknown';
  }
  return {
    text: text.slice(0, ${BROWSER_TAB_ACTION_TEXT_LIMIT}).trim() || null,
    textCompleteness: truncated ? 'truncated' : uncertain ? 'unknown' : 'complete',
    inputState
  };
})()`

export async function readCdpBrowserTabActionDocument(
  send: CdpCommandSender,
  pageId: string | number,
  partitionId: string | null
): Promise<BrowserTabActionDocument | null> {
  const before = frameTree.parse(await send('Page.getFrameTree')).frameTree.frame
  const { executionContextId } = world.parse(
    await send('Page.createIsolatedWorld', {
      frameId: before.id,
      worldName: 'orca-tab-actions'
    })
  )
  const { value } = result.parse(
    await send('Runtime.evaluate', {
      expression: DOCUMENT_SCRIPT,
      contextId: executionContextId,
      returnByValue: true
    })
  ).result
  const after = frameTree.parse(await send('Page.getFrameTree')).frameTree.frame
  const url = before.url + (before.urlFragment ?? '')
  if (
    !before.loaderId ||
    before.id !== after.id ||
    before.loaderId !== after.loaderId ||
    url !== after.url + (after.urlFragment ?? '')
  ) {
    return null
  }
  const text = value.text && redactSecretLike(value.text)
  return {
    ...value,
    text: text?.slice(0, BROWSER_TAB_ACTION_TEXT_LIMIT) || null,
    ...(text !== value.text ? { textCompleteness: 'unknown' } : {}),
    committedUrl: redactBrowserMetadata({ url }).url,
    documentRevision: JSON.stringify([pageId, before.id, before.loaderId]),
    partitionId
  }
}
