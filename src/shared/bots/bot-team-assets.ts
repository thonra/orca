import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { SMART_BOT_SKILL_LIMIT, SmartSkillReferenceSchema } from './bot-smart-skills'
import { BOT_GROUP_MAX_MEMBERS } from './bot-group-record-schema'

export const BOT_TEAM_ASSET_DOCUMENT_MAX_BYTES = 32 * 1024
export const BOT_TEAM_MEMBER_ASSET_MAX_BYTES = 96 * 1024
export const BOT_TEAM_STARTER_DIR = 'starter'
const name = () => z.string().trim().min(1).max(160)

export const BotTeamAssetDocumentSchema = lazyZodSchema(() =>
  z.strictObject({
    path: z.string().min(1).max(512),
    text: z.string().max(BOT_TEAM_ASSET_DOCUMENT_MAX_BYTES)
  })
)

export const BotTeamSkillSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('catalog'),
      name: name(),
      source: z.string().trim().min(1).max(160),
      ref: SmartSkillReferenceSchema
    }),
    z.strictObject({
      kind: z.literal('bundled'),
      name: name(),
      documents: z.array(BotTeamAssetDocumentSchema).min(1).max(24)
    })
  ])
)

export const BotTeamAssetsSchema = lazyZodSchema(() =>
  z.strictObject({
    skills: z.array(BotTeamSkillSchema).max(SMART_BOT_SKILL_LIMIT).optional(),
    starter: z.array(BotTeamAssetDocumentSchema).max(8).optional()
  })
)

export const BotTeamAssetSourceSchema = lazyZodSchema(() =>
  z.strictObject({
    groupId: z.string().min(1).max(128),
    revision: z.number().int().nonnegative(),
    memberIndex: z
      .number()
      .int()
      .min(0)
      .max(BOT_GROUP_MAX_MEMBERS - 1)
  })
)

export const BotTeamAssetCaptureSchema = lazyZodSchema(() =>
  BotTeamAssetSourceSchema.extend({
    kind: z.enum(['skill', 'starter']),
    name: z.string().min(1).max(255)
  })
)

export type BotTeamAssets = z.infer<typeof BotTeamAssetsSchema>
export type BotTeamAssetDocument = z.infer<typeof BotTeamAssetDocumentSchema>
export type BotTeamSkill = z.infer<typeof BotTeamSkillSchema>
export type BotTeamAssetSource = z.infer<typeof BotTeamAssetSourceSchema>
export type BotTeamAssetCapture = z.infer<typeof BotTeamAssetCaptureSchema>
export type BotTeamAssetSourceCatalog = {
  skills: { name: string; description: string }[]
  starter: string[]
}

export type BotTeamSkillLinkReview = {
  id: string
  roleId: string
  name: string
  source: string
  outside?: string
  changed?: boolean
}

export function skillLinkNeedsApproval(
  link: Pick<BotTeamSkillLinkReview, 'outside' | 'changed'>
): boolean {
  return Boolean(link.outside || link.changed)
}
