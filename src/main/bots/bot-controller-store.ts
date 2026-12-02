import type { Bot } from '../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { BotHostUpdates } from '../../shared/rpc-contract/bots-params'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'

export type BotEdit = BotHostUpdates | ((bot: Bot) => BotHostUpdates | null)

export type BotStore = Required<
  Pick<
    RuntimeStore,
    | 'getBots'
    | 'saveBot'
    | 'removeBot'
    | 'getProjectGroups'
    | 'createProjectGroup'
    | 'getFolderWorkspaces'
    | 'updateFolderWorkspace'
  >
> &
  Pick<
    RuntimeStore,
    | 'assertBotProfileWritable'
    | 'discardUncommittedPresetTeamBots'
    | 'flushPendingOrThrowAsync'
    | 'runDurableMutation'
  >

// Its home folder is already made or gone on disk, so the record must not wait out the save debounce: a
// quit or crash inside it would bring back a deleted bot, or lose a new one's record beside its folder.
export async function persistBotStore(store: BotStore): Promise<void> {
  await store.flushPendingOrThrowAsync?.({ drainToStableGeneration: false })
}

export async function saveNewBot(
  store: BotStore,
  make: () => Promise<Bot>,
  presetTeam?: Bot['presetTeam'],
  assertCurrent?: () => void
): Promise<Bot> {
  if (!presetTeam) {
    const bot = await make()
    store.saveBot(bot)
    await persistBotStore(store)
    return bot
  }
  if (!store.runDurableMutation || !store.discardUncommittedPresetTeamBots) {
    throw new Error('The bot store cannot confirm that the preset bot was saved.')
  }
  await store.discardUncommittedPresetTeamBots({
    hostId: LOCAL_EXECUTION_HOST_ID,
    deploymentId: presetTeam.deploymentId
  })
  const existing = store
    .getBots()
    .find(
      ({ hostId, presetTeam: saved }) =>
        hostId === LOCAL_EXECUTION_HOST_ID &&
        saved?.deploymentId === presetTeam.deploymentId &&
        saved.roleId === presetTeam.roleId
    )
  if (existing) {
    await persistBotStore(store)
    return existing
  }
  const bot = await make()
  const refusal = await store.runDurableMutation<{ error: unknown } | null>(() => {
    try {
      assertCurrent?.()
    } catch (error) {
      return { value: { error }, persist: false }
    }
    store.saveBot(bot)
    return {
      value: null,
      rollbackIfRevisionUnchanged: true,
      rollback: () => {
        store.removeBot(bot)
      }
    }
  })
  if (refusal) {
    throw refusal.error
  }
  return bot
}

function isBotStore(store: RuntimeStore | null): store is RuntimeStore & BotStore {
  return Boolean(
    store?.getBots &&
    store.saveBot &&
    store.removeBot &&
    store.getProjectGroups &&
    store.createProjectGroup &&
    store.getFolderWorkspaces &&
    store.updateFolderWorkspace
  )
}

export function requireBotStore(
  store: RuntimeStore | null,
  access: 'read' | 'write' = 'read'
): BotStore {
  if (!isBotStore(store)) {
    throw new Error('runtime_unavailable')
  }
  if (access === 'write') {
    store.assertBotProfileWritable?.()
  }
  return store
}

export function requireStoredBot(store: BotStore, botId: string): Bot {
  const bot = store.getBots().find((entry) => entry.id === botId)
  if (!bot) {
    throw new Error('bot_not_found')
  }
  return bot
}
