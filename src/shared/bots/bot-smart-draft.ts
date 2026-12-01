import {
  SMART_BOT_SKILL_LIMIT,
  SMART_SKILL_POOL_LIMIT,
  SmartSkillReferenceSchema
} from './bot-smart-skills'
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BotNameSchema, BOT_NAME_MAX_LENGTH } from '../bot-types'
import {
  draftGenerationRequestSchema,
  type DraftGenerationFailure
} from '../text-generation/draft-generation'
import { BotProposalSeedSchema, BOT_PURPOSE_MAX_LENGTH } from './bot-proposal'
import { BotTeamPresetChoice } from './bot-team-deployment'

export const BOT_SOUL_DRAFT_LIMIT = 6000
export const BOT_WATCHES_LIMIT = 300
export const BOT_ACTIONS_LIMIT = 500
export const BOT_REPORTS_LIMIT = 200

export const botSmartProposalSchema = lazyZodSchema(() =>
  BotProposalSeedSchema.omit({ templateId: true })
    .extend({
      name: BotNameSchema,
      skillRecommendations: z.array(z.string().max(64)).max(SMART_BOT_SKILL_LIMIT).optional()
    })
    .strict()
)

export const botSmartDraftRequestSchema = lazyZodSchema(() =>
  draftGenerationRequestSchema.extend({
    mode: z.literal('team').optional(),
    currentDraft: z
      .object({
        name: z.string().max(BOT_NAME_MAX_LENGTH),
        purpose: z.string().max(BOT_PURPOSE_MAX_LENGTH),
        watches: z.string().max(BOT_WATCHES_LIMIT).optional(),
        does: z.string().max(BOT_ACTIONS_LIMIT).optional(),
        reports: z.string().max(BOT_REPORTS_LIMIT).optional(),
        automations: botSmartProposalSchema.shape.automations
      })
      .strict(),
    eligibleSkills: z
      .array(
        z.strictObject({
          id: z.string().regex(/^skill-[0-9]{1,2}$/),
          ref: SmartSkillReferenceSchema,
          name: z.string().min(1).max(160),
          description: z.string().max(400)
        })
      )
      .max(SMART_SKILL_POOL_LIMIT)
      .optional()
  })
)

export const botSmartTeamSchema = lazyZodSchema(() =>
  z.strictObject({
    preset: BotTeamPresetChoice,
    name: BotNameSchema,
    reason: z.string().trim().min(1).max(600),
    members: z
      .array(
        z.strictObject({
          id: z.string().max(32),
          name: BotNameSchema,
          purpose: z.string().trim().min(1).max(BOT_PURPOSE_MAX_LENGTH),
          soul: z.string().trim().min(1).max(BOT_SOUL_DRAFT_LIMIT)
        })
      )
      .min(1)
      .max(3)
  })
)

export type BotSmartTeam = z.infer<typeof botSmartTeamSchema>

export const botSmartRefinementSchema = lazyZodSchema(() =>
  z.strictObject({
    reply: z.string().trim().min(1).max(1000),
    draft: botSmartProposalSchema.nullable()
  })
)

export type BotSmartProposal = z.infer<typeof botSmartProposalSchema>
export type BotSmartDraftRequest = z.infer<typeof botSmartDraftRequestSchema>
export type BotSmartDraftResult =
  | ({ status: 'ready'; team?: BotSmartTeam } & z.infer<typeof botSmartRefinementSchema>)
  | DraftGenerationFailure

export type BotSmartDraftApi = {
  generate: (request: BotSmartDraftRequest) => Promise<BotSmartDraftResult>
  cancel: (requestId: string) => Promise<void>
}
