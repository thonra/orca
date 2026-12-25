import type { RefObject } from 'react'
import { hasUnsavedNewBotDraft } from './create/new-bot-draft'
import { useBotDialogLeaveGuards } from './create/use-bot-dialog-leave-guards'
import type { NewBotDialogProps } from './new-bot-dialog-props'

/** New bot's leave guards, counting Smart work and the chosen project group as unsaved too. */
export function useNewBotLeaveGuards({
  createInFlight,
  close,
  opened: { proposal, fromShare, initialName, initialPurpose },
  changed,
  ...current
}: Parameters<typeof hasUnsavedNewBotDraft>[0] & {
  createInFlight: RefObject<boolean>
  close: () => void
  opened: Pick<NewBotDialogProps, 'proposal' | 'fromShare' | 'initialName' | 'initialPurpose'>
  /** Smart work or the project group differs from how the form opened. */
  changed: boolean
}) {
  const unsaved =
    changed ||
    hasUnsavedNewBotDraft(current, {
      proposal,
      fromShare: fromShare !== undefined,
      initialName,
      initialPurpose
    })
  return useBotDialogLeaveGuards({
    createInFlight,
    // Settings also drops the apps allowed in the link's review, which Back would keep.
    hasUnsavedManageHostsDraft: unsaved || Boolean(fromShare?.toolIds.length),
    hasUnsavedInDialogDraft: unsaved,
    close
  })
}
