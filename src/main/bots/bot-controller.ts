import { notifyLocalBotOwnershipGone } from '../persistence/window-ownership-item-gone'
import { BotShareNameChanges } from './sharing/bot-share-name-changes'
import {
  type BotEdit,
  type BotHomeAgentUpdate,
  type BotStore,
  findBotDeleteWorkspace,
  persistBotStore,
  requireBotStore,
  type BotHomeFollowChanges,
  type BotHomeSave,
  saveHomePermissionFollowed,
  requireStoredBot,
  saveBotHomeChange,
  saveNewBot
} from './bot-controller-store'
import { saveClearedHome, type ClearedBotChat } from './bot-home-clear'
// The bots on this computer, each homed in a folder workspace of the hidden Bots project group.
import type { BotPictureRevision } from '../../shared/bot-avatar'
import type { Bot } from '../../shared/bot-types'
import { assertBotNameFree } from './bot-free-name'
import { areHostBotsEnabled, assertHostBotsEnabled } from './access/bot-team-policy'
import {
  applyBotUpdates,
  type BotCreateParams,
  type BotDeleteParams
} from '../../shared/rpc-contract/bots-params'
import type { BotControllerDependencies } from './bot-controller-dependencies'
import { botOfferCreation } from './requests/bot-offer-creation'
import {
  assertBotOwnsHome,
  type BotSpecialty,
  botHomeFolder,
  readBotRoster,
  writeBotHome
} from './bot-home'
import { type BotSlackIcons, botSlackIconsOf } from './connectors/bot-slack-icon-store'
import { type BotMemoryRecord, hostBotMemoryRecord } from './bot-memory-record'
import { stampBotLinkOwners } from '../../shared/bot-link-owners'
import {
  BotAvatarUploadGate,
  botForManualPicture,
  knownBotPicture,
  readBotHomePicture
} from './avatars/bot-avatar-revision'
import { createBotGroupHome, type HomeRecord } from './bot-home-workspace'
import { withoutBotHandover } from './bot-side-chat-handover'
import { suspendBotOwnSkillsSync } from './bot-own-skills-suspend'
import type { BotHomeOf } from '../../shared/bots/bot-home-of'
import { prepareNewBot, type BotOrigin } from './bot-new-record'
import * as teamDeployment from '../../shared/bots/bot-team-deployment'

export type { BotOrigin } from './bot-new-record'
export type { BotControllerDependencies } from './bot-controller-dependencies'

export class BotController {
  // One change at a time: two creates must never write the same home folder.
  private tail: Promise<unknown> = Promise.resolve()
  private readonly avatarUploads: BotAvatarUploadGate<BotStore>

  /** Each bot's MEMORY.md as Orca last recorded it: turn ends restore against it, Forget edits it. */
  readonly memory: BotMemoryRecord
  /** The drawn Slack icons of colored or dressed mascots, kept in Orca's app data. */
  readonly slackIcons: BotSlackIcons

  /** Fires when a teammate Home's title changes (bot-share-name-changes.ts). */
  readonly shareNames = new BotShareNameChanges()

  constructor(private readonly deps: BotControllerDependencies) {
    this.memory = hostBotMemoryRecord(deps.filesystem)
    this.slackIcons = botSlackIconsOf(this, deps, (work) => this.serialize(work))
    this.avatarUploads = new BotAvatarUploadGate(
      {
        filesystem: deps.filesystem,
        botsRoot: deps.botsRoot,
        notifyBotsWritten: deps.notifyBotsWritten,
        requireStore: (access) => requireBotStore(deps.getStore(), access),
        requireBot: requireStoredBot
      },
      (work) => this.serialize(work)
    )
  }

  /** Off, bots take no conversations or runs, and nothing creates or opens one; their homes stay. */
  enabled(): boolean {
    return areHostBotsEnabled(this.deps.getStore()?.getSettings())
  }

  assertEnabled(): void {
    assertHostBotsEnabled(this.deps.getStore()?.getSettings())
  }

  list(): Bot[] {
    return this.deps.getStore()?.getBots?.() ?? []
  }

  /** A fresh Generate can recover a lost profile save. A concurrent catalog change keeps its original guard. */
  async generationRevision(
    botId: string,
    seen: number,
    epoch?: string
  ): Promise<BotPictureRevision> {
    const store = requireBotStore(this.deps.getStore())
    const listed = requireStoredBot(store, botId)
    const home = await readBotHomePicture(this.deps, listed)
    return this.serialize(async () => {
      const currentStore = requireBotStore(this.deps.getStore())
      const current = requireStoredBot(currentStore, botId)
      if (
        current !== listed ||
        (listed.avatarRevision ?? 0) !== seen ||
        listed.avatarRevisionEpoch !== epoch
      ) {
        return { revision: seen, epoch }
      }
      const bot = await knownBotPicture(this.deps, home)
      if (listed !== bot) {
        currentStore.saveBot(bot)
        this.deps.notifyBotsWritten(false)
      }
      return { revision: bot.avatarRevision ?? 0, epoch: bot.avatarRevisionEpoch }
    })
  }

  /** The list with what a client needs to draw it as this host's own sidebar does. */
  listing(): { bots: Bot[]; botsEnabled: boolean; hideBotCreatedWorkspaces: boolean } {
    return {
      bots: this.list(),
      botsEnabled: this.enabled(),
      hideBotCreatedWorkspaces: this.deps.getStore()?.getUI?.().hideBotCreatedWorkspaces !== false
    }
  }

  private readonly specialties = new Map<string, BotSpecialty>()

  async roster() {
    return readBotRoster(this.list(), this.deps.filesystem, this.deps.botsRoot(), this.specialties)
  }

  /** `origin`: made from a link (with its sharer's SOUL.md) or a built-in template; its first turn runs
   *  first-run rules like any new bot's. */
  create(input: BotCreateParams, origin?: BotOrigin, assertCurrent?: () => void): Promise<Bot> {
    return this.serialize(async () => {
      assertCurrent?.()
      const store = requireBotStore(this.deps.getStore(), 'write')
      const bot = await saveNewBot(
        store,
        () => prepareNewBot(this.deps, store, input, origin, assertCurrent),
        origin?.presetTeam,
        assertCurrent
      )
      this.deps.notifyBotsWritten(true)
      return bot
    })
  }

  discardUncommittedPresetTeamBots(deployment: teamDeployment.BotTeamDeploymentRef): Promise<void> {
    return this.serialize(async () => {
      const store = requireBotStore(this.deps.getStore())
      if (!store.discardUncommittedPresetTeamBots) {
        throw new Error('The bot store cannot confirm which preset bots were saved.')
      }
      if (await store.discardUncommittedPresetTeamBots(deployment)) {
        this.deps.notifyBotsWritten(false)
      }
    })
  }

  readonly offers = botOfferCreation({
    queue: (work) => this.serialize(() => work(requireBotStore(this.deps.getStore(), 'write'))),
    makeBot: (store, input, origin, checkpoint) =>
      prepareNewBot(this.deps, store, input, origin, undefined, checkpoint),
    deleteBot: (botId) => this.delete({ botId, deleteFolder: true }, true),
    notify: () => this.deps.notifyBotsWritten(true)
  })
  readonly createFromOffer = this.offers.local

  /** A hidden home for a bot group, made as a bot's is: `<bots root>/group-<slug>` in Bots. */
  createGroupHome(name: string, agent: Bot['agent'], home?: HomeRecord) {
    return this.serialize(() =>
      createBotGroupHome(this.deps, requireBotStore(this.deps.getStore()), name, agent, home)
    )
  }

  /** A function reads the bot as saved, inside the queue, so a concurrent edit is not lost. */
  update(botId: string, edit: BotEdit): Promise<Bot> {
    return this.serialize(async () => {
      const store = requireBotStore(this.deps.getStore(), 'write')
      const home = await readBotHomePicture(this.deps, requireStoredBot(store, botId))
      const updates = typeof edit === 'function' ? edit(home.bot) : edit
      if (updates === null) {
        return home.bot
      }
      const pictureChoice = [updates.avatar, updates.avatarColor, updates.avatarOutfit].some(
        (value) => value !== undefined
      )
      const bot =
        updates.avatar !== undefined
          ? await botForManualPicture(this.deps, home, () => store.getFolderWorkspaces())
          : pictureChoice
            ? await knownBotPicture(this.deps, home)
            : home.bot
      if (updates.name !== undefined) {
        assertBotNameFree(store.getBotsIncludingPending?.() ?? store.getBots(), updates.name, botId)
      }
      const updated: Bot = { ...applyBotUpdates(bot, updates), updatedAt: Date.now() }
      if (updated.agent !== bot.agent) {
        teamDeployment.assertBotReplyOnlyAgent(bot, updated.agent)
      }
      // Any picture, color or outfit choice counts, even one that sets the same value again. Every other edit
      // keeps the highest revision seen, so rewriting bot.json from a record that lost it can't lower it.
      if (pictureChoice) {
        delete updated.generatedOverMascot
        updated.avatarRevision = (bot.avatarRevision ?? 0) + 1
      }
      const next = stampBotLinkOwners(bot, updated, () => this.deps.accountUserId?.() ?? null)
      if (home.known || pictureChoice) {
        await writeBotHome(this.deps.filesystem, botHomeFolder(next, this.deps.botsRoot()), next)
        this.specialties.delete(bot.id)
      }
      if (next.name !== bot.name) {
        store.updateFolderWorkspace(bot.folderWorkspaceId, { name: next.name })
      }
      store.saveBot(next)
      if (updates.smartCreation || updates.projectGroupScope !== undefined) {
        await persistBotStore(store)
      }
      this.shareNames.saved(bot, next)
      this.deps.notifyBotsWritten(next.name !== bot.name)
      if (next.agent !== bot.agent) {
        this.deps.botAgentChanged?.(next)
      }
      return next
    })
  }

  setReviewedHomeProject(
    botId: string,
    resolve: (bot: Bot) => Bot['projectGroupScope']
  ): Promise<void> {
    return this.serialize(async () => {
      const store = requireBotStore(this.deps.getStore())
      const bot = requireStoredBot(store, botId)
      const scope = resolve(bot)
      if (scope !== undefined) {
        store.saveBot({ ...bot, projectGroupScope: scope, updatedAt: Date.now() })
      }
      await persistBotStore(store)
      if (scope !== undefined) {
        this.deps.notifyBotsWritten(false)
      }
    })
  }

  /** A square PNG of at least Slack's 512 px becomes the bot's picture, kept in its home. With
   *  `expectedAvatarRevision`, refused (bot_avatar_changed, nothing written) once any other picture,
   *  color or outfit write has landed since that revision. */
  setAvatarImage(
    botId: string,
    png: Uint8Array,
    expectedAvatarRevision?: number,
    expectedAvatarEpoch?: string
  ): Promise<Bot> {
    return this.avatarUploads.setImage(botId, png, expectedAvatarRevision, expectedAvatarEpoch)
  }

  /** The uploaded picture's PNG and stored avatar label, read lock-free unless that bot's avatar is mid-write. */
  readAvatarUpload(botId: string): Promise<{ png: Buffer | null; avatar: string | null }> {
    return this.avatarUploads.read(botId)
  }

  /** The uploaded picture's PNG; null when the bot shows a mascot, an emoji or its initial. */
  readAvatarImage(botId: string): Promise<Buffer | null> {
    return this.readAvatarUpload(botId).then((upload) => upload.png)
  }

  /** Not a user edit: the Chat module names that person's Home Chat and its agent. Throws
   *  bot_not_shared, writing nothing, once a teammate's share is gone. */
  setHome(id: string, of: BotHomeOf, home: BotHomeSave, agent?: BotHomeAgentUpdate): Promise<Bot> {
    return this.serialize(async () => {
      const store = requireBotStore(this.deps.getStore())
      const { previous, next } = await saveBotHomeChange(this.deps, store, id, of, home, agent)
      this.shareNames.saved(previous, next)
      this.deps.notifyBotsWritten(false)
      if (next.agent !== previous.agent) {
        this.deps.botAgentChanged?.(next)
      }
      return next
    })
  }

  /** Not a user edit: a chat was cleared in place, which begins again the Home it is. */
  homeCleared = (chat: ClearedBotChat) => this.serialize(() => saveClearedHome(this.deps, chat))

  /** Not a user edit: the mode each of Default bots' Home chats now follows, by bot. */
  setHomePermissionFollowed(changes: ReadonlyMap<string, BotHomeFollowChanges>): Promise<void> {
    return this.serialize(async () => saveHomePermissionFollowed(this.deps, changes))
  }

  /** Its owner's first turn in its Chat is handled, so first-run rules end; a no-op for a bot not in them. */
  endFirstRun(botId: string): Promise<void> {
    return this.serialize(async () => {
      const store = requireBotStore(this.deps.getStore())
      const bot = store.getBots().find((entry) => entry.id === botId)
      if (bot?.firstRun) {
        const { firstRun: _done, remoteOfferKickoff: _remoteOfferKickoff, ...rest } = bot
        store.saveBot({ ...rest, updatedAt: Date.now() })
        this.deps.notifyBotsWritten(false)
      }
    })
  }

  delete(params: BotDeleteParams, includePending = false): Promise<{ deleted: boolean }> {
    const { botId, deleteFolder } = params
    return this.serialize(async () => {
      const store = requireBotStore(this.deps.getStore())
      const bot = requireStoredBot(store, botId, includePending)
      const folderPath = botHomeFolder(bot, this.deps.botsRoot())
      if (deleteFolder) {
        await assertBotOwnsHome(this.deps.filesystem, folderPath, botId)
      }
      // First, so none starts a run in a workspace being torn down; a failure leaves the bot to retry.
      await this.deps.deleteBotAutomations(botId)
      // Before its workspace goes, so its group turns freeze and a room it anchored moves.
      await this.deps.leaveBotGroups?.(botId)
      // Missing after a by-hand removal or an earlier failed delete; either way, go on.
      const workspace = findBotDeleteWorkspace(store, bot, folderPath, includePending)
      if (workspace) {
        // Stops the workspace's processes, which could otherwise hold the folder open.
        await this.deps.deleteFolderWorkspace(workspace.id)
      }
      await suspendBotOwnSkillsSync(botId, folderPath, async () => {
        if (deleteFolder) {
          // Before the record goes, so a failed removal can be retried.
          await this.deps.filesystem.removeTree(folderPath)
        }
        store.removeBot(bot)
      })
      this.specialties.delete(bot.id)
      this.avatarUploads.forget(bot.id)
      await persistBotStore(store)
      notifyLocalBotOwnershipGone(bot.folderWorkspaceId)
      await this.deps.forgetBot?.(bot.id)
      this.deps.notifyBotsWritten(true)
      return { deleted: true }
    }, botId)
  }

  private serialize<T>(work: () => Promise<T>, suppressBotId?: string): Promise<T> {
    const step = suppressBotId ? () => withoutBotHandover(suppressBotId, work) : work
    const run = this.tail.then(step, step)
    this.tail = run.catch(() => undefined)
    return run
  }
}
