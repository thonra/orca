import { createHash } from 'node:crypto'
import {
  BOT_TEAM_PICTURE_MAX_BYTES,
  BotTeamPresentationSchema,
  type BotTeamPresentation
} from '../../shared/bots/bot-team-presentation'
import { isBotAvatarImage, mascotAvatar, uploadAvatar } from '../../shared/bot-avatar'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { withoutHiddenCharacters } from './sharing/bot-package-content'
import { stripPngMetadata } from './sharing/png-metadata-strip'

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
