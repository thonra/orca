import {
  normalizeBotProjectGroups,
  readProjectGroupRef,
  updateBotProjectGroupAssignment
} from '../../shared/bots/bot-project-groups'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { PersistedUIState } from '../../shared/orca-profiles/persisted-ui-state-types'
import type { IpcHandleListener, IpcHandleRegistrar } from '../ipc/lazy-ipc-group'
import type { Store } from '../persistence/loading-store/store'
import { isWslMoveWindowWriteHeld } from '../persistence/moving-wsl-projects/quiescence/wsl-move-window-write-hold'

/** Placement has its own command, so a window's general UI write can change only the filter. */
export function keepStoredBotPlacements(
  store: Pick<Store, 'getUI'>,
  updates: Partial<PersistedUIState>
): Partial<PersistedUIState> {
  if (updates.botProjectGroups === undefined) {
    return updates
  }
  return {
    ...updates,
    botProjectGroups: {
      ...normalizeBotProjectGroups(store.getUI().botProjectGroups),
      filter: normalizeBotProjectGroups({ filter: updates.botProjectGroups?.filter }).filter
    }
  }
}

export function registerBotProjectGroupPlacementIpc(
  store: Pick<Store, 'getUI' | 'updateUI' | 'getBots'>,
  registrar: IpcHandleRegistrar,
  isTrustedSender: (sender: Parameters<IpcHandleListener>[0]['sender']) => boolean
): void {
  registrar.handle('ui:setBotProjectGroup', (event, rawBot: unknown, rawGroup: unknown) => {
    if (!isTrustedSender(event.sender) || isWslMoveWindowWriteHeld()) {
      throw new Error('The current window cannot move Bots between project groups.')
    }
    const bot = readProjectGroupRef(rawBot)
    const group = rawGroup === null ? null : readProjectGroupRef(rawGroup)
    if (!bot || group === undefined) {
      throw new Error('Invalid Bot sidebar placement.')
    }
    const current = normalizeBotProjectGroups(store.getUI().botProjectGroups)
    // A pending deployment must distinguish an owner clearing placement from an unfinished write.
    const rememberDefault =
      group === null &&
      bot.hostId === LOCAL_EXECUTION_HOST_ID &&
      store.getBots().some((candidate) => candidate.id === bot.id && candidate.presetTeam)
    const next = updateBotProjectGroupAssignment(current, bot, group, rememberDefault)
    if (current !== next) {
      store.updateUI({ botProjectGroups: next })
    }
  })
}
