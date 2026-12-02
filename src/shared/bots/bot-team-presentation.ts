import * as z from 'zod'
import { BOT_MASCOT_IDS } from '../bot-avatar'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BotAvatarColorSchema } from './bot-avatar-color'
import { BotStoredOutfitSchema } from './bot-avatar-outfit'

export const BOT_TEAM_PICTURE_MAX_BYTES = 384 * 1024
export const BOT_TEAM_INTRO_MAX_LENGTH = 2000
export const BotTeamIntroSchema = lazyZodSchema(() =>
  z.string().trim().max(BOT_TEAM_INTRO_MAX_LENGTH)
)

export const BotTeamPictureSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('mascot'),
      id: z.enum(BOT_MASCOT_IDS),
      color: BotAvatarColorSchema.optional(),
      outfit: BotStoredOutfitSchema.optional()
    }),
    z.strictObject({
      kind: z.literal('image'),
      png: z
        .base64()
        .min(4)
        .max(Math.ceil(BOT_TEAM_PICTURE_MAX_BYTES / 3) * 4)
    })
  ])
)

export const BotTeamPresentationSchema = lazyZodSchema(() =>
  z.strictObject({ picture: BotTeamPictureSchema.optional(), intro: BotTeamIntroSchema.optional() })
)

export type BotTeamPicture = z.infer<typeof BotTeamPictureSchema>
export type BotTeamPresentation = z.infer<typeof BotTeamPresentationSchema>
