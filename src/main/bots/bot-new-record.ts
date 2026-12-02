// A new bot's record before its home exists: its id, defaults, and what an import made it from.
import { randomUUID } from 'node:crypto'
import { randomMascotAvatar } from '../../shared/bot-avatar'
import type { Bot } from '../../shared/bot-types'
import type { BotImportedFrom } from '../../shared/bots/bot-import'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { BotCreateParams } from '../../shared/rpc-contract/bots-params'
import { LOOK_AROUND_DEFAULTS } from '../../shared/bots/bot-look-around'
import { freeBotName } from './bot-free-name'

/** Where a new bot came from, kept on its record. */
export type BotOrigin = Partial<
  Pick<Bot, 'sharedFrom' | 'templateId' | 'smartCreation' | 'smartSkills' | 'presetTeam'>
> & { soul?: string }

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
  origin: Omit<BotOrigin, 'soul'>,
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
    paused: false,
    ...(input.projectGroupScope !== undefined
      ? { projectGroupScope: input.projectGroupScope }
      : {}),
    notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
    members: [],
    slack: null,
    chatSessionId: null,
    ...(origin.presetTeam
      ? { lookAround: { ...LOOK_AROUND_DEFAULTS, on: false }, tidyUp: { on: false } }
      : { firstRun: true }),
    ...origin,
    ...(input.importFrom ? { importedFrom: importedFrom(input.importFrom) } : {}),
    linear: null,
    github: null,
    createdAt: now,
    updatedAt: now
  }
}
