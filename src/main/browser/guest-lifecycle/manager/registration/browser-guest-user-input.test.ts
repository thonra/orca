// @vitest-environment happy-dom
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installBrowserGuestEditProtection } from '../../../../../preload/browser/edit-protection/browser-guest-edit-protection'
import {
  installBrowserGuestDiscardProtection,
  readBrowserGuestDiscardProtection
} from './browser-guest-discard-protection'
import { readBrowserGuestUserInput } from './browser-guest-user-input'

/** A guest whose document is this test's DOM, watched by the production preload observer. */
function observedGuest() {
  const answer: { challenge: (payload: unknown) => void } = { challenge: () => {} }
  const mainFrame = {
    frames: [],
    send: (_channel: string, payload: unknown) => answer.challenge(payload)
  }
  const guest = Object.assign(new EventEmitter(), {
    id: 7,
    mainFrame,
    isDestroyed: () => false,
    isCrashed: () => false,
    isCurrentlyAudible: () => false,
    isDevToolsOpened: () => false,
    isLoading: () => false,
    getURL: () => 'https://example.com/',
    navigationHistory: { getActiveIndex: () => 0, getEntryAtIndex: () => ({}) },
    session: {}
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: discard protection only reads the frame, state and history members this fixture implements.
  const page = guest as unknown as Electron.WebContents
  const dispose = installBrowserGuestDiscardProtection(page, () => {})
  installBrowserGuestEditProtection({
    send: (channel, payload) =>
      guest.emit('ipc-message', { sender: guest, senderFrame: mainFrame }, channel, payload),
    on: (_channel, listener) => {
      answer.challenge = listener
    }
  })
  return { page, guest, dispose }
}

function edit(isTrusted: boolean): void {
  const event = new Event('input', { bubbles: true })
  Object.defineProperty(event, 'isTrusted', { value: isTrusted })
  document.querySelector('input')?.dispatchEvent(event)
}

let observed: ReturnType<typeof observedGuest>

beforeEach(() => {
  vi.stubGlobal('MutationObserver', undefined)
  document.body.innerHTML = '<input>'
  observed = observedGuest()
})

afterEach(() => {
  observed.dispose()
  vi.unstubAllGlobals()
})

it('tells a person typing apart from a page that dispatches its own input events', () => {
  const { page, guest } = observed
  expect(readBrowserGuestUserInput(page)).toEqual({ userInput: 'none', submitted: false })

  edit(false)
  expect(readBrowserGuestUserInput(page).userInput).toBe('none')
  expect(readBrowserGuestDiscardProtection(page).reason).toBe('edits')

  edit(true)
  edit(false)
  expect(readBrowserGuestUserInput(page).userInput).toBe('detected')

  guest.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(readBrowserGuestUserInput(page).userInput).toBe('detected')
  guest.emit('did-navigate')
  expect(readBrowserGuestUserInput(page).userInput).toBe('unknown')
})
