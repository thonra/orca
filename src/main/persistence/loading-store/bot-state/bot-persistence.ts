import { splitBotsByOlderBuildSupport, type Bot } from '../../../../shared/bot-types'
import {
  isImmutableBotSnapshot,
  markImmutableBotSnapshot,
  orderBotsBySavedOrder
} from '../../../../shared/bots/bot-lookup-index'
import type { StoreRuntimeState } from '../store-runtime-state'
import type { WriteSchedulingOperations } from '../profile-writing/write-scheduling'
import { scheduleSave } from '../profile-writing/write-scheduling'
import { revokeAgentSessionPublicationFences } from '../../../runtime/agent-session/agent-session-publication-fence'
import type { SavedBotTeamPreset } from '../../../../shared/bots/bot-team-library'
import type { BotTeamDeploymentRef } from '../../../../shared/bots/bot-team-deployment'
import { BotFailureError } from '../../../../shared/bots/bot-failure-copy'

type BotRuntime = Pick<
  StoreRuntimeState,
  | 'fatalMutationError'
  | 'lastDurableWriteGeneration'
  | 'runDurableMutation'
  | 'state'
  | 'writeGeneration'
>

/** The profile domains a bot write changes. */
const BOT_SAVE_DOMAINS = [
  'bots',
  'botsNewerAgents',
  'botOrder',
  'botsPermissionDefaultMigrated'
] as const

type CachedBots = {
  bots: readonly Bot[] | undefined
  botsNewerAgents: readonly Bot[] | undefined
  botOrder: readonly string[] | undefined
  botsLength: number
  newerLength: number
  orderLength: number
  botsSnapshot: readonly Bot[]
  newerSnapshot: readonly Bot[]
  orderSnapshot: readonly string[]
  ordered: Bot[]
}

function snapshotOf<T>(items: readonly T[] | undefined): readonly T[] {
  if (!items) {
    return []
  }
  return isImmutableBotSnapshot(items) ? items : [...items]
}

function sameSnapshot<T>(
  source: readonly T[] | undefined,
  snapshot: readonly T[],
  expectedLength: number
): boolean {
  if (!source) {
    return expectedLength === 0
  }
  if (source.length !== expectedLength) {
    return false
  }
  if (isImmutableBotSnapshot(source)) {
    return true
  }
  return source.every((entry, index) => entry === snapshot[index])
}

const botPersistenceContext = Symbol('BotPersistence')
type BotPersistenceContext = {
  runtime: BotRuntime
  scheduling: WriteSchedulingOperations
  cached: CachedBots | null
  pendingPresetBots: Map<string, number>
}

function pendingPresetBirths({ runtime, pendingPresetBots }: BotPersistenceContext) {
  for (const [id, generation] of pendingPresetBots) {
    if (generation <= runtime.lastDurableWriteGeneration) {
      pendingPresetBots.delete(id)
    }
  }
  return pendingPresetBots
}

export class BotPersistence {
  readonly [botPersistenceContext]: BotPersistenceContext

  constructor(runtime: BotRuntime, scheduling: WriteSchedulingOperations) {
    this[botPersistenceContext] = {
      runtime,
      scheduling,
      cached: null,
      pendingPresetBots: new Map()
    }
  }

  getBotTeamPresets(): readonly SavedBotTeamPreset[] {
    return this[botPersistenceContext].runtime.state.botTeamPresets ?? []
  }

  assertBotProfileWritable(): void {
    if (this[botPersistenceContext].runtime.fatalMutationError) {
      throw new BotFailureError('profileSaveNeedsRestart')
    }
  }

  saveBotTeamPresets(presets: SavedBotTeamPreset[]): void {
    const { runtime, scheduling } = this[botPersistenceContext]
    runtime.state.botTeamPresets = presets
    scheduleSave(scheduling, ['botTeamPresets'])
  }

  getBots(): Bot[] {
    const context = this[botPersistenceContext]
    const { state } = context.runtime
    const { bots, botsNewerAgents, botOrder } = state
    const { cached } = context
    if (
      cached &&
      cached.bots === bots &&
      cached.botsNewerAgents === botsNewerAgents &&
      cached.botOrder === botOrder &&
      sameSnapshot(bots, cached.botsSnapshot, cached.botsLength) &&
      sameSnapshot(botsNewerAgents, cached.newerSnapshot, cached.newerLength) &&
      sameSnapshot(botOrder, cached.orderSnapshot, cached.orderLength)
    ) {
      return cached.ordered
    }
    const botsLength = bots?.length ?? 0
    const newerLength = botsNewerAgents?.length ?? 0
    const orderLength = botOrder?.length ?? 0
    let ordered: Bot[]
    if (newerLength === 0 && !botOrder) {
      ordered = bots ? (isImmutableBotSnapshot(bots) ? bots : [...bots]) : []
    } else {
      const all = [...(bots ?? []), ...(botsNewerAgents ?? [])]
      ordered = botOrder ? orderBotsBySavedOrder(all, botOrder) : all
    }
    markImmutableBotSnapshot(ordered)
    context.cached = {
      bots,
      botsNewerAgents,
      botOrder,
      botsLength,
      newerLength,
      orderLength,
      botsSnapshot: snapshotOf(bots),
      newerSnapshot: snapshotOf(botsNewerAgents),
      orderSnapshot: snapshotOf(botOrder),
      ordered
    }
    return ordered
  }

  getDurablePresetTeamBots(): Bot[] {
    const pendingPresetBots = pendingPresetBirths(this[botPersistenceContext])
    return this.getBots().filter((bot) => bot.presetTeam && !pendingPresetBots.has(bot.id))
  }

  private pendingTeamMembers(deployment: BotTeamDeploymentRef): Bot[] {
    const context = this[botPersistenceContext]
    const pending = pendingPresetBirths(context)
    return pending.size
      ? this.getBots().filter(
          (bot) =>
            bot.hostId === deployment.hostId &&
            bot.presetTeam?.deploymentId === deployment.deploymentId &&
            pending.has(bot.id)
        )
      : []
  }

  async assertPresetTeamRevision(deployment: BotTeamDeploymentRef): Promise<void> {
    if (this.pendingTeamMembers(deployment).length > 0) {
      await this[botPersistenceContext].runtime.runDurableMutation(
        () => ({ value: undefined, persist: false }),
        { verifyRevision: true }
      )
    }
  }

  async discardUncommittedPresetTeamBots(deployment: BotTeamDeploymentRef): Promise<boolean> {
    if (this.pendingTeamMembers(deployment).length === 0) {
      return false
    }
    return this[botPersistenceContext].runtime.runDurableMutation(
      () => {
        const members = this.pendingTeamMembers(deployment)
        for (const bot of members) {
          this.removeBot(bot)
        }
        return { value: members.length > 0, persist: false }
      },
      { verifyRevision: true }
    )
  }

  private setBots(bots: Bot[]): void {
    const context = this[botPersistenceContext]
    const { state } = context.runtime
    const { readable, newer } = splitBotsByOlderBuildSupport(bots)
    markImmutableBotSnapshot(readable)
    state.bots = readable
    if (newer.length > 0) {
      const botOrder = markImmutableBotSnapshot(bots.map((bot) => bot.id))
      const ordered = markImmutableBotSnapshot([...bots])
      markImmutableBotSnapshot(newer)
      state.botsNewerAgents = newer
      state.botOrder = botOrder
      context.cached = {
        bots: readable,
        botsNewerAgents: newer,
        botOrder,
        botsLength: readable.length,
        newerLength: newer.length,
        orderLength: botOrder.length,
        botsSnapshot: readable,
        newerSnapshot: newer,
        orderSnapshot: botOrder,
        ordered
      }
    } else {
      delete state.botsNewerAgents
      delete state.botOrder
      context.cached = {
        bots: readable,
        botsNewerAgents: undefined,
        botOrder: undefined,
        botsLength: readable.length,
        newerLength: 0,
        orderLength: 0,
        botsSnapshot: readable,
        newerSnapshot: [],
        orderSnapshot: [],
        ordered: readable
      }
    }
  }

  /** Replaces by id in place, or appends: the cloud's older hello takes the first bots in this order. */
  saveBot(bot: Bot): void {
    revokeAgentSessionPublicationFences([JSON.stringify(['bot', bot.id])])
    const context = this[botPersistenceContext]
    const { runtime, scheduling } = context
    const bots = this.getBots()
    const exists = bots.some((entry) => entry.id === bot.id)
    if (!exists && bot.presetTeam) {
      // scheduleSave gives this new row the next generation, which a recovery view must see committed.
      pendingPresetBirths(context).set(bot.id, runtime.writeGeneration + 1)
    }
    this.setBots(exists ? bots.map((entry) => (entry.id === bot.id ? bot : entry)) : [...bots, bot])
    runtime.state.botsPermissionDefaultMigrated = true
    scheduleSave(scheduling, BOT_SAVE_DOMAINS)
  }

  removeBot(bot: Pick<Bot, 'id' | 'hostId'>): boolean {
    const { scheduling, pendingPresetBots } = this[botPersistenceContext]
    const bots = this.getBots()
    const remaining = bots.filter((entry) => entry.id !== bot.id || entry.hostId !== bot.hostId)
    if (remaining.length === bots.length) {
      return false
    }
    revokeAgentSessionPublicationFences([JSON.stringify(['bot', bot.id])])
    pendingPresetBots.delete(bot.id)
    this.setBots(remaining)
    scheduleSave(scheduling, BOT_SAVE_DOMAINS)
    return true
  }
}
