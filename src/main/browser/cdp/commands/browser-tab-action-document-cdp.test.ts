import { Window } from 'happy-dom'
import { expect, it } from 'vitest'
import { readCdpBrowserTabActionDocument } from './browser-tab-action-document-cdp'

async function inspect(region: string, base = 'https://example.test/', closed = false) {
  const url = 'https://example.test/'
  const window = new Window({ url, settings: { enableJavaScriptEvaluation: true } })
  try {
    window.document.head.innerHTML = `<base href="${base}">`
    window.document.body.innerHTML = `<nav><button type="button" data-menu="site" aria-controls="links" aria-expanded="false">Menu</button><div id="links" hidden>${region}</div></nav><p>Article</p>`
    window.HTMLElement.prototype.checkVisibility = () => true
    return await readCdpBrowserTabActionDocument(
      async (method, params) => {
        if (method === 'Page.getFrameTree') {
          return { frameTree: { frame: { id: 'a', loaderId: 'b', url } } }
        }
        if (method === 'Page.createIsolatedWorld') {
          return { executionContextId: 1 }
        }
        const [value, ...hosts]: unknown[] = window.eval(String(params?.expression))
        return {
          result: {
            deepSerializedValue: {
              type: 'array',
              value: [
                { type: 'string', value },
                ...hosts.map((_, i) => ({
                  type: 'node',
                  value: { shadowRoot: closed && i === 1 ? { mode: 'closed' } : null }
                }))
              ]
            }
          }
        }
      },
      1,
      'partition'
    )
  } finally {
    await window.happyDOM.close()
  }
}

it('only proves comparable navigation for inspectable link regions', async () => {
  const link = '<a href="news" role="link" tabindex="0">News</a>'
  const clean = await inspect(link)
  expect(clean?.inputState).toBe('clear')
  expect(clean?.navigationFingerprint).toBeDefined()
  expect((await inspect(link.replace('news', 'other')))?.navigationFingerprint).not.toBe(
    clean?.navigationFingerprint
  )
  expect((await inspect(link, 'https://example.test/another/'))?.navigationFingerprint).not.toBe(
    clean?.navigationFingerprint
  )
  const hidden = await inspect(link, undefined, true)
  expect(hidden?.inputState).toBe('unknown')
  expect(hidden?.navigationFingerprint).toBeUndefined()
  for (const other of ['<input>', '<site-header></site-header>', '<span contenteditable></span>']) {
    const unsafe = await inspect(link + other)
    expect(unsafe?.inputState).toBe('unknown')
    expect(unsafe?.navigationFingerprint).toBeUndefined()
  }
})
