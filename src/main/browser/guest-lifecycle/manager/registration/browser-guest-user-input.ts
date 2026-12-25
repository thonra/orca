import type { GuestUserInput } from '../../../../../shared/browser/guest-lifecycle/browser-guest-organization'
import type { ProtectionOwner } from './browser-guest-post-latch'
import { readChildFrames } from './browser-guest-subframe-tree'

export const guestProtectionOwners = new WeakMap<Electron.WebContents, ProtectionOwner>()

/** Unlike discard protection, this tells a person's own input apart from fields the page changed. */
export function readBrowserGuestUserInput(guest: Electron.WebContents): {
  userInput: GuestUserInput
  submitted: boolean
} {
  const owner = guestProtectionOwners.get(guest)
  if (!owner) {
    return { userInput: 'unknown', submitted: false }
  }
  const children = readChildFrames(guest)
  const frames = children?.map((frame) => owner.subframes.get(frame)) ?? []
  const submitted =
    owner.currentPost ||
    owner.pendingSameDocPostCount !== null ||
    frames.some((frame) => frame && (frame.post || frame.pendingSameDocPostCount !== null))
  if (owner.currentEdited === 'user' || frames.some((frame) => frame?.edited === 'user')) {
    return { userInput: 'detected', submitted }
  }
  const answered =
    !owner.unavailable &&
    !owner.navigating &&
    owner.dirty !== null &&
    children !== null &&
    frames.every((frame) => frame && !frame.navigating && frame.dirty !== null)
  return { userInput: answered ? 'none' : 'unknown', submitted }
}
