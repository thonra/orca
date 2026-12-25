export type GuestCloseBlock = 'edits' | 'post' | 'frames' | 'guest' | 'protected'

/** Whether a person typed or changed something, as opposed to scripts on the page. */
export type GuestUserInput = 'detected' | 'none' | 'unknown'

export type BrowserGuestOrganizationEvidence = {
  url: string
  navigationRevision: number
  inputSafe: boolean
  closeBlock?: GuestCloseBlock
  userInput: GuestUserInput
  /** Reopening the page would lose the result of a submitted form. */
  submitted: boolean
  emptyRedirect: boolean
  gone: boolean
}
