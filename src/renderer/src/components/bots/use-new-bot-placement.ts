import { useState, type RefObject } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { botProjectGroupScope } from '@/lib/bot-project-group-scope'
import type { BotCreateParams } from '../../../../shared/rpc-contract/bots-params'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  matchesProjectGroup,
  type BotProjectGroupRef
} from '../../../../shared/bots/bot-project-groups'
import { useNewBotProjectField } from './BotProjectPicker'
import type { NewBotDialogProps } from './new-bot-dialog-props'

/** Where a new bot goes: the project it works in, and the project group it is listed in. Neither
 *  changes the other. */
export function useNewBotPlacement(
  hostId: ExecutionHostId,
  nameRef: RefObject<HTMLInputElement | null>,
  {
    fromOffer,
    offerAcceptance,
    takingOver
  }: Pick<NewBotDialogProps, 'fromOffer' | 'offerAcceptance' | 'takingOver'>
) {
  const project = useNewBotProjectField(hostId, undefined, offerAcceptance?.sourceHostId, nameRef)
  // The group the Bots list is filtered to, so the bot made shows there, unless another bot or a
  // workspace asked for this one.
  const filter = useAppStoreKey('botProjectGroups', (groups) => groups.filter)
  const asked = Boolean(fromOffer || offerAcceptance || takingOver)
  const initialGroup = !asked && typeof filter === 'object' ? filter : null
  const [projectGroup, setProjectGroup] = useState<BotProjectGroupRef | null>(initialGroup)
  const params: Pick<BotCreateParams, 'projectGroupScope' | 'projectId'> = {
    projectGroupScope: botProjectGroupScope(hostId, projectGroup),
    ...(project.projectId ? { projectId: project.projectId } : {})
  }
  return {
    project,
    projectGroup,
    setProjectGroup,
    params,
    dirty: project.dirty || !matchesProjectGroup(projectGroup, initialGroup),
    reset: () => {
      project.reset()
      setProjectGroup(initialGroup)
    }
  }
}

export type NewBotPlacement = ReturnType<typeof useNewBotPlacement>
