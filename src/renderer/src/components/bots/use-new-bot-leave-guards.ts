import type { RefObject } from 'react'
import { hasUnsavedNewBotDraft } from './create/new-bot-draft'
import { useBotDialogLeaveGuards } from './create/use-bot-dialog-leave-guards'
import { useManageProjectsSettingsAction } from '@/components/new-workspace/type-ahead/manage-settings-navigation'
import type { NewBotDialogProps } from './new-bot-dialog-props'

/** New bot's leave guards, counting Smart work, the project and its group as unsaved too. */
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
  /** Smart work, the project or its group differs from how the form opened. */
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
  // Settings also drops the apps allowed in the link's review, which Back would keep.
  const unsavedForSettings = unsaved || Boolean(fromShare?.toolIds.length)
  const openManageProjects = useManageProjectsSettingsAction(unsavedForSettings, close)
  const guards = useBotDialogLeaveGuards({
    createInFlight,
    hasUnsavedManageHostsDraft: unsavedForSettings,
    hasUnsavedInDialogDraft: unsaved,
    close
  })
  return {
    ...guards,
    handleManageProjects: (repoId: string | null): void => {
      if (!createInFlight.current) {
        openManageProjects(repoId)
      }
    }
  }
}
