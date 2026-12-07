import { createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import {
  BROWSER_TAB_ACTION_HEADING_LIMIT,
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
const NAVIGATION_SAMPLE_LIMIT = 4_096
const navigationFingerprintKey = randomBytes(32)
const result = lazyZodSchema(() =>
  z.object({
    result: z.object({
      value: browserTabActionDocumentSchema
        .pick({ text: true, heading: true, textCompleteness: true, inputState: true })
        .extend({ navigationSample: z.string().max(NAVIGATION_SAMPLE_LIMIT).optional() })
    })
  })
)

const ARIA_WIDGET_ROLES = [
  'button',
  'checkbox',
  'combobox',
  'grid',
  'gridcell',
  'link',
  'listbox',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'progressbar',
  'radio',
  'radiogroup',
  'scrollbar',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'tablist',
  'textbox',
  'tree',
  'treegrid',
  'treeitem'
]

// An isolated world keeps page scripts from replacing the native DOM getters used here.
const DOCUMENT_SCRIPT = `(() => {
  if (!document.body || !['http:', 'https:'].includes(location.protocol) || document.designMode === 'on') {
    return { text: null, textCompleteness: 'unknown', inputState: 'unknown' };
  }
  const widgets = ${JSON.stringify(
    [
      ...ARIA_WIDGET_ROLES.map((role) => `[role~="${role}" i]`),
      '[contenteditable]',
      '[aria-valuetext]',
      '[aria-valuenow]',
      '[aria-selected]',
      '[aria-checked]',
      '[aria-haspopup]:not([aria-haspopup="false" i])',
      '[aria-expanded]',
      '[aria-pressed]',
      '[aria-autocomplete]',
      '[tabindex]:not([tabindex="-1"])',
      '[onclick]',
      '[oninput]',
      '[onchange]'
    ].join(', ')
  )};
  const controls = 'button, datalist, fieldset, form, input, label, meter, output, progress, select, summary, textarea';
  const opaque = 'iframe, frame, object, embed, canvas';
  // A native navigation button without value-bearing attributes can only contribute chrome here.
  const navigationSelector = 'nav, [role="navigation" i]';
  const navigationAttributes = new Set(['aria-controls', 'aria-expanded', 'aria-label', 'class', 'id', 'title', 'type']);
  const navigationOmissions = new Set();
  const omitted = new Set();
  let inputState = 'clear';
  for (const el of document.querySelectorAll('*')) {
    const opaqueRoot = el.shadowRoot || el.localName.includes('-') || el.hasAttribute('is') || el.matches(opaque);
    const widget = el.matches(widgets);
    const navigation = !opaqueRoot && el instanceof HTMLButtonElement && !el.form &&
      (!el.hasAttribute('type') || el.type === 'button') &&
      (!el.hasAttribute('aria-expanded') || el.matches('[aria-expanded="true"], [aria-expanded="false"]')) &&
      Array.from(el.attributes).every(({ name }) => navigationAttributes.has(name))
      ? el.closest(navigationSelector)
      : null;
    const controlled = navigation && el.hasAttribute('aria-controls')
      ? el.getAttribute('aria-controls').trim().split(/\\s+/).map(id => document.getElementById(id))
      : [];
    const navigationButton = navigation && controlled.every(region =>
      region && region.closest(navigationSelector) === navigation && !region.contains(el) &&
      !region.matches(controls) && !region.matches(widgets) && !region.matches(opaque)
    );
    if (opaqueRoot || (widget && !navigationButton)) inputState = 'unknown';
    if (!opaqueRoot && !widget && !el.matches(controls)) continue;
    omitted.add(el);
    if (navigationButton) {
      navigationOmissions.add(el);
      for (const region of controlled) navigationOmissions.add(region);
    }
    // A widget can render its value or options outside of its own subtree.
    for (const attr of ['aria-owns', 'aria-controls', 'aria-activedescendant', 'aria-labelledby', 'aria-describedby', 'aria-details']) {
      for (const id of (el.getAttribute(attr) || '').split(/\\s+/)) {
        const related = id && document.getElementById(id);
        if (related) omitted.add(related);
      }
    }
  }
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
  const readText = (root, limit, nodeLimit) => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let text = '';
    let clipped = false;
    let visited = 0;
    let node;
    while ((node = walk.nextNode()) && text.length <= limit && visited++ < nodeLimit) {
      const parent = node.parentElement;
      if (!parent || parent.closest('script, style, noscript, template') || !parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue;
      let ancestor = parent;
      while (ancestor && !omitted.has(ancestor)) ancestor = ancestor.parentElement;
      if (ancestor) continue;
      const source = node.textContent;
      if (source.length > limit) clipped = true;
      const chunk = source.slice(0, limit + 1);
      if (root === document.body) {
        const normalized = chunk.replace(/\\s+/g, ' ').trim();
        if (normalized) text += (text ? ' ' : '') + normalized;
      } else {
        text += chunk;
      }
    }
    return { text: text.slice(0, limit).replace(/\\s+/g, ' ').trim(), truncated: clipped || !!node || text.length > limit };
  };
  const body = readText(document.body, ${BROWSER_TAB_ACTION_TEXT_LIMIT}, 8_000);
  const navigationSample = !body.truncated && inputState === 'clear' &&
    omitted.size > 0 && omitted.size <= 16 && omitted.size === navigationOmissions.size
    ? JSON.stringify(Array.from(navigationOmissions, element => element.outerHTML))
    : undefined;
  let heading;
  let mainHeading;
  let headingsChecked = 0;
  for (const element of document.querySelectorAll('h1')) {
    if (headingsChecked++ === 24) break;
    const insideMain = element.closest('main, [role="main"]');
    if (element.closest('nav, footer, aside, [aria-hidden="true"]') || (!insideMain && element.closest('header'))) continue;
    const sample = readText(element, ${BROWSER_TAB_ACTION_HEADING_LIMIT}, 128);
    if (!sample.text || sample.truncated) continue;
    if (insideMain) {
      mainHeading = sample.text;
      break;
    }
    heading ??= sample.text;
  }
  return {
    text: body.text || null,
    heading: mainHeading ?? heading,
    navigationSample: navigationSample?.length <= ${NAVIGATION_SAMPLE_LIMIT} ? navigationSample : undefined,
    textCompleteness: omitted.size ? 'unknown' : body.truncated ? 'truncated' : 'complete',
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
  const heading = value.heading && redactSecretLike(value.heading)
  const navigation = value.navigationSample
  const navigationFingerprint =
    navigation && text && text === value.text && redactSecretLike(navigation) === navigation
      ? createHmac('sha256', navigationFingerprintKey).update(navigation).digest('hex')
      : undefined
  return {
    text: text?.slice(0, BROWSER_TAB_ACTION_TEXT_LIMIT) || null,
    ...(heading && heading === value.heading ? { heading } : {}),
    ...(navigationFingerprint ? { navigationFingerprint } : {}),
    textCompleteness: text !== value.text ? 'unknown' : value.textCompleteness,
    inputState: value.inputState,
    committedUrl: redactBrowserMetadata({ url }).url,
    documentRevision: JSON.stringify([pageId, before.id, before.loaderId]),
    partitionId
  }
}
