export type GuestCloseBlock = 'edits' | 'post' | 'frames' | 'guest' | 'protected'

export type BrowserGuestOrganizationEvidence = {
  url: string
  navigationRevision: number
  inputSafe: boolean
  closeBlock?: GuestCloseBlock
  emptyRedirect: boolean
  gone: boolean
}
