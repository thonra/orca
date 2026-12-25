import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import { redactKagiSessionToken } from '../../../../shared/browser/navigation/browser-url'
import type { BrowserGuestOrganizationEvidence } from '../../../../shared/browser/guest-lifecycle/browser-guest-organization'
import { readBrowserGuestDiscardProtection } from '../manager/registration/browser-guest-discard-protection'
import { readBrowserGuestUserInput } from '../manager/registration/browser-guest-user-input'
import { readBrowserGuestCurrentFormData } from '../manager/registration/browser-page-state-form-data'
import { readBrowserGuestMetadata } from './browser-guest-metadata'

type Response = { url: string; redirected: boolean; gone: boolean }
const responses = new WeakMap<Electron.WebContents, Response>()

export function observeBrowserGuestOrganizationNavigation(guest: Electron.WebContents): () => void {
  let redirectUrl: string | undefined
  const didStart = (
    event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>
  ): void => {
    if (event.isMainFrame && !event.isSameDocument) {
      redirectUrl = undefined
      responses.delete(guest)
    }
  }
  const didRedirect = (
    event: Electron.Event<Electron.WebContentsDidRedirectNavigationEventParams>
  ): void => {
    if (event.isMainFrame && !event.isSameDocument) {
      redirectUrl = event.url
    }
  }
  const didNavigate = (_event: Electron.Event, url: string, status: number): void => {
    responses.set(guest, {
      url,
      redirected: url === redirectUrl && status >= 200 && status < 300,
      gone: status === 410
    })
    redirectUrl = undefined
  }
  guest.on('did-start-navigation', didStart)
  guest.on('did-redirect-navigation', didRedirect)
  guest.on('did-navigate', didNavigate)
  return () => {
    responses.delete(guest)
    guest.off('did-start-navigation', didStart)
    guest.off('did-redirect-navigation', didRedirect)
    guest.off('did-navigate', didNavigate)
  }
}

export async function readBrowserGuestOrganizationEvidence(
  guest: Electron.WebContents
): Promise<BrowserGuestOrganizationEvidence | undefined> {
  if (guest.isDestroyed() || guest.isCrashed() || guest.isLoadingMainFrame()) {
    return undefined
  }
  const url = guest.getURL()
  const metadata = readBrowserGuestMetadata(guest)
  if (
    !metadata ||
    metadata.errorPage ||
    metadata.loadError ||
    metadata.hasCertificateFailure ||
    metadata.loading ||
    metadata.url !== url ||
    redactKagiSessionToken(url) !== url ||
    !/^https?:\/\//iu.test(url)
  ) {
    return undefined
  }
  const response = responses.get(guest)
  let obsoleteResponse = false
  if (response?.url === url && (response.redirected || response.gone)) {
    const documentCheck = response.redirected
      ? `document.body.children.length === 0 && !document.body.textContent?.trim() &&
        !document.querySelector('script, meta[http-equiv]')`
      : `!document.querySelector('a[href], area[href], audio[controls], video[controls], meta[http-equiv]')`
    const code = `document.contentType === 'text/html' &&
      document.readyState === 'complete' && !!document.body && (${documentCheck})`
    obsoleteResponse = await withTimeout(
      guest.executeJavaScriptInIsolatedWorld(409, [{ code }]).then(
        (value: unknown) => value === true,
        () => false
      ),
      1_000,
      false
    )
    if (
      guest.isDestroyed() ||
      guest.isLoadingMainFrame() ||
      guest.getURL() !== url ||
      responses.get(guest) !== response ||
      readBrowserGuestMetadata(guest)?.navigationRevision !== metadata.navigationRevision
    ) {
      return undefined
    }
  }
  const { protection, reason } = readBrowserGuestDiscardProtection(guest)
  const form = readBrowserGuestCurrentFormData(guest)
  const { userInput, submitted } = readBrowserGuestUserInput(guest)
  const closeBlock =
    reason === 'edits' || reason === 'frames' || reason === 'post'
      ? reason
      : form === 'form-data'
        ? 'post'
        : protection === 'protected'
          ? 'protected'
          : protection !== 'discardable' || form !== 'none'
            ? 'guest'
            : undefined
  return {
    url,
    navigationRevision: metadata.navigationRevision,
    inputSafe: !closeBlock,
    closeBlock,
    userInput,
    submitted: submitted || form === 'form-data',
    emptyRedirect: obsoleteResponse && response?.redirected === true,
    gone: obsoleteResponse && response?.gone === true
  }
}
