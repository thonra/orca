// A new bot's record before its home exists: its id, defaults, and what an import made it from.
import { randomUUID } from 'node:crypto'
import { BOT_AVATAR_FILE, randomMascotAvatar } from '../../shared/bot-avatar'
import type { Bot } from '../../shared/bot-types'
import { BOT_IMPORT_REPLY_FILE, type BotImportedFrom } from '../../shared/bots/bot-import'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { BotCreateParams } from '../../shared/rpc-contract/bots-params'
import { LOOK_AROUND_DEFAULTS } from '../../shared/bots/bot-look-around'
import { freeBotName } from './bot-free-name'
import { join } from 'node:path'
import { proposalSoul } from '../../shared/bots/bot-proposal'
import { botTemplate } from '../../shared/bots/bot-templates'
import { templateBotFolderName } from '../../shared/bots/bot-template-view'
import type { BotControllerDependencies } from './bot-controller'
import type { BotAllocationCheckpoint, BotStore } from './bot-controller-store'
import { botHomeFolder, writeBotHome } from './bot-home'
import { makeBotsHome } from './bot-home-workspace'
import type { BotTeamPreferences } from '../../shared/bots/bot-team-library'
import type { BotTeamAssetDocument } from '../../shared/bots/bot-team-assets'
import { writeTeamAssetFiles } from './bot-team-assets'
import { linkBotOwnSkills } from './bot-own-skills'
import { confirmLinkedSkillFiles, type ReviewedSkillLink } from './bot-team-reviewed-skills'
import { BOT_TEAM_INTRO_FILE } from './bot-team-presentation'

/** Where a new bot came from, kept on its record. */
export type BotOrigin = Partial<
  Pick<
    Bot,
    | 'sharedFrom'
    | 'templateId'
    | 'smartCreation'
    | 'smartSkills'
    | 'presetTeam'
    | 'presetConnections'
    | 'presetAutomationDrafts'
  >
> & {
  soul?: string
  teamPreferences?: BotTeamPreferences
  initialAvatarPng?: Buffer
  teamIntroduction?: string
  teamFiles?: BotTeamAssetDocument[]
  teamSkillLinks?: readonly ReviewedSkillLink[]
}

/** What a new bot keeps of the import it was made by; the reply itself goes in its home. */
function importedFrom({
  reply,
  ...from
}: NonNullable<BotCreateParams['importFrom']>): BotImportedFrom {
  return { ...from, ...(reply?.trim() ? { reply: true } : {}) }
}

export function newBotRecord(
  input: BotCreateParams,
  now: number,
  {
    teamPreferences: preferences,
    ...origin
  }: Omit<
    BotOrigin,
    'soul' | 'initialAvatarPng' | 'teamIntroduction' | 'teamFiles' | 'teamSkillLinks'
  >,
  bots: readonly Pick<Bot, 'id' | 'name'>[]
): Omit<Bot, 'folder' | 'folderWorkspaceId'> {
  return {
    id: randomUUID(),
    name: freeBotName(bots, input.name),
    hostId: LOCAL_EXECUTION_HOST_ID,
    agent: input.agent ?? 'claude',
    ...(input.launch ? { launch: input.launch } : {}),
    ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
    avatar: input.avatar === undefined ? randomMascotAvatar(null) : input.avatar,
    ...(input.avatarColor ? { avatarColor: input.avatarColor } : {}),
    ...(input.avatarOutfit ? { avatarOutfit: input.avatarOutfit } : {}),
    ...(input.projectId ? { projectId: input.projectId } : {}),
    paused: false,
    ...(input.projectGroupScope !== undefined
      ? { projectGroupScope: input.projectGroupScope }
      : {}),
    notifications: preferences?.notifications ?? {
      needsPermission: true,
      taskComplete: true,
      couldNotFinish: true
    },
    members: [],
    slack: null,
    ...(origin.presetConnections?.slackReplies ? { slackMirror: false } : {}),
    chatSessionId: null,
    ...(origin.presetTeam
      ? { lookAround: { ...LOOK_AROUND_DEFAULTS, on: false }, tidyUp: { on: false } }
      : { firstRun: true }),
    ...origin,
    ...(preferences?.routeWorkersByTaskWorkspace !== undefined
      ? { routeWorkersByTaskWorkspace: preferences.routeWorkersByTaskWorkspace }
      : {}),
    ...(preferences?.itemsStale !== undefined ? { itemsStale: preferences.itemsStale } : {}),
    ...(preferences?.lookAround
      ? {
          lookAround: {
            ...preferences.lookAround,
            ...(preferences.lookAround.on ? { since: now } : {})
          }
        }
      : {}),
    ...(preferences?.tidyUp
      ? { tidyUp: { ...preferences.tidyUp, ...(preferences.tidyUp.on ? { since: now } : {}) } }
      : {}),
    ...(input.importFrom ? { importedFrom: importedFrom(input.importFrom) } : {}),
    linear: null,
    github: null,
    createdAt: now,
    updatedAt: now
  }
}

/** The new bot with its home written, not yet saved; run inside the queue. */
export async function prepareNewBot(
  deps: Pick<
    BotControllerDependencies,
    'botsRoot' | 'createFolderWorkspace' | 'deleteFolderWorkspace' | 'filesystem'
  >,
  store: BotStore,
  input: BotCreateParams,
  {
    soul,
    initialAvatarPng,
    teamIntroduction,
    teamFiles,
    teamSkillLinks,
    ...origin
  }: BotOrigin = {},
  assertCurrent?: () => void,
  checkpoint?: BotAllocationCheckpoint
): Promise<Bot> {
  const { filesystem } = deps
  const draft = newBotRecord(
    input,
    Date.now(),
    origin,
    store.getBotsIncludingPending?.() ?? store.getBots()
  )
  const slug = templateBotFolderName(
    draft.name,
    botTemplate(origin.templateId),
    input.templateNameShown
  )
  const folder = checkpoint ? `${slug}-${draft.id}` : slug
  await checkpoint?.({ ...draft, folder, folderWorkspaceId: draft.id })
  const initialSoul =
    soul ?? input.smart?.soul ?? (input.seed && proposalSoul(draft.name, input.seed))
  const bot: Bot = {
    ...draft,
    ...(await makeBotsHome(
      deps,
      store,
      folder,
      draft.name,
      draft.agent,
      async (path, folder) => {
        await writeBotHome(
          filesystem,
          path,
          { ...draft, folder, folderWorkspaceId: '' },
          initialSoul
        )
        if (initialAvatarPng) {
          await filesystem.writeBytes(join(path, BOT_AVATAR_FILE), initialAvatarPng)
        }
        if (teamIntroduction) {
          await filesystem.writeText(join(path, BOT_TEAM_INTRO_FILE), teamIntroduction)
        }
        if (teamFiles?.length) {
          await writeTeamAssetFiles(filesystem, path, teamFiles)
          await linkBotOwnSkills(path)
        }
      },
      { assertCurrent, fixedFolder: Boolean(checkpoint) }
    ))
  }
  if (assertCurrent || teamSkillLinks?.length) {
    try {
      if (teamSkillLinks?.length) {
        await confirmLinkedSkillFiles(teamSkillLinks)
      }
      assertCurrent?.()
    } catch (error) {
      await deps.deleteFolderWorkspace(bot.folderWorkspaceId)
      await filesystem.removeTree(botHomeFolder(bot, deps.botsRoot()))
      throw error
    }
  }
  const reply = input.importFrom?.reply?.trim()
  if (reply) {
    // The old bot's own words: read as data by the import, never sent as a turn.
    const home = botHomeFolder(bot, deps.botsRoot())
    await deps.filesystem.makeDirectory(join(home, 'import'))
    await deps.filesystem.writeText(join(home, BOT_IMPORT_REPLY_FILE), `${reply}\n`)
  }
  return bot
}
