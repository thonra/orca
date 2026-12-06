import type { Bot } from '../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { BotHostUpdates } from '../../shared/rpc-contract/bots-params'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'

export type BotEdit = BotHostUpdates | ((bot: Bot) => BotHostUpdates | null)
export type BotAllocationCheckpoint = (draft: Bot) => Promise<void>
type OfferStorage = Pick<
  RuntimeStore,
  | 'getBotOfferRow'
  | 'saveBotOfferRow'
  | 'saveBotOfferDraft'
  | 'flushPendingOrThrowAsync'
  | 'getBotsIncludingPending'
>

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
  OfferStorage &
  Pick<
    RuntimeStore,
    'assertBotProfileWritable' | 'discardUncommittedPresetTeamBots' | 'runDurableMutation'
  >

export type BotOfferStore = BotStore & Required<OfferStorage>

export function requireBotOfferStore(store: BotStore): asserts store is BotOfferStore {
  if (
    !store.getBotOfferRow ||
    !store.saveBotOfferRow ||
    !store.saveBotOfferDraft ||
    !store.flushPendingOrThrowAsync ||
    !store.getBotsIncludingPending
  ) {
    throw new Error('runtime_unavailable')
  }
}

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

export async function saveBotChatSession(
  store: BotStore,
  botId: string,
  chatSessionId: string
): Promise<Bot> {
  const bot = requireStoredBot(store, botId)
  const next = { ...bot, chatSessionId, updatedAt: Date.now() }
  store.saveBot(next)
  // Recovery must find the same Home when its kickoff outlived a lost reply or restart.
  if (bot.remoteOfferKickoff && bot.firstRun) {
    await persistBotStore(store).catch((error: unknown) => {
      store.saveBot(bot)
      throw error
    })
  }
  return next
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

export function requireStoredBot(store: BotStore, botId: string, includePending = false): Bot {
  const bots = (includePending && store.getBotsIncludingPending?.()) || store.getBots()
  const bot = bots.find((entry) => entry.id === botId)
  if (!bot) {
    throw new Error('bot_not_found')
  }
  return bot
}
