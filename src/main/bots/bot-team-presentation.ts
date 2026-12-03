import { createHash } from 'node:crypto'
import {
  BOT_TEAM_INTRO_MAX_LENGTH,
  BOT_TEAM_PICTURE_MAX_BYTES,
  BotTeamIntroSchema,
  BotTeamPresentationSchema,
  type BotTeamPresentation
} from '../../shared/bots/bot-team-presentation'
import { isBotAvatarImage, mascotAvatar, uploadAvatar } from '../../shared/bot-avatar'
import type { Bot } from '../../shared/bot-types'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { withoutHiddenCharacters } from './sharing/bot-package-content'
import { ownPath } from './sharing/bot-share-own-path'
import { stripPngMetadata } from './sharing/png-metadata-strip'
import { ownTeamBotHome, readOwnedTeamFile } from './bot-team-source-files'

// The note stays in the Home when an older app resaves the Bot record.
export const BOT_TEAM_INTRO_FILE = '.orca-team-introduction'

export async function readTeamIntroduction(bot: Bot): Promise<string | undefined> {
  if (!bot.presetTeam) {
    return undefined
  }
  const home = await ownTeamBotHome(bot)
  if (!(await ownPath(home, BOT_TEAM_INTRO_FILE))) {
    return undefined
  }
  const bytes = await readOwnedTeamFile(home, [BOT_TEAM_INTRO_FILE], BOT_TEAM_INTRO_MAX_LENGTH * 4)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  return BotTeamIntroSchema.parse(withoutHiddenCharacters(text)) || undefined
}

export function normalizeTeamPresentation(
  presentation: BotTeamPresentation | undefined
): BotTeamPresentation | undefined {
  const intro = withoutHiddenCharacters(presentation?.intro ?? '').trim() || undefined
  const picture = presentation?.picture
  if (picture?.kind === 'image') {
    const input = Buffer.from(picture.png, 'base64')
    const png =
      input.byteLength <= BOT_TEAM_PICTURE_MAX_BYTES && isBotAvatarImage(input)
        ? stripPngMetadata(input)
        : null
    if (!png) {
      throw new InvalidArgumentError('Choose a valid square PNG under 384 KB for the team picture.')
    }
    return BotTeamPresentationSchema.parse({
      picture: { kind: 'image', png: png.toString('base64') },
      intro
    })
  }
  return picture || intro ? BotTeamPresentationSchema.parse({ picture, intro }) : undefined
}

export function teamPictureFields(picture: BotTeamPresentation['picture']): {
  avatar?: string
  avatarColor?: string
  avatarOutfit?: string
  png?: Buffer
} {
  if (!picture) {
    return {}
  }
  if (picture.kind === 'mascot') {
    return {
      avatar: mascotAvatar(picture.id),
      avatarColor: picture.color,
      avatarOutfit: picture.outfit
    }
  }
  const png = Buffer.from(picture.png, 'base64')
  const digest = createHash('sha256').update(png).digest('hex').slice(0, 16)
  return { avatar: uploadAvatar(digest), png }
}
