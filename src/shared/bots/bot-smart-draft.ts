import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BotNameSchema, BOT_NAME_MAX_LENGTH } from '../bot-types'
import {
  draftGenerationRequestSchema,
  type DraftGenerationFailure
} from '../text-generation/draft-generation'
import { BotProposalSeedSchema, BOT_PURPOSE_MAX_LENGTH } from './bot-proposal'

export const BOT_SOUL_DRAFT_LIMIT = 6000
export const BOT_WATCHES_LIMIT = 300
export const BOT_ACTIONS_LIMIT = 500
export const BOT_REPORTS_LIMIT = 200

export const botSmartProposalSchema = lazyZodSchema(() =>
  BotProposalSeedSchema.omit({ templateId: true }).extend({ name: BotNameSchema }).strict()
)

export const botSmartDraftRequestSchema = lazyZodSchema(() =>
  draftGenerationRequestSchema.extend({
    currentDraft: z
      .object({
        name: z.string().max(BOT_NAME_MAX_LENGTH),
        purpose: z.string().max(BOT_PURPOSE_MAX_LENGTH),
        watches: z.string().max(BOT_WATCHES_LIMIT).optional(),
        does: z.string().max(BOT_ACTIONS_LIMIT).optional(),
        reports: z.string().max(BOT_REPORTS_LIMIT).optional(),
        automations: botSmartProposalSchema.shape.automations
      })
      .strict()
  })
)

export const botSmartRefinementSchema = lazyZodSchema(() =>
  z.strictObject({
    reply: z.string().trim().min(1).max(1000),
    draft: botSmartProposalSchema.nullable()
  })
)

export type BotSmartProposal = z.infer<typeof botSmartProposalSchema>
export type BotSmartDraftRequest = z.infer<typeof botSmartDraftRequestSchema>
export type BotSmartDraftResult =
  | ({ status: 'ready' } & z.infer<typeof botSmartRefinementSchema>)
  | DraftGenerationFailure

export type BotSmartDraftApi = {
  generate: (request: BotSmartDraftRequest) => Promise<BotSmartDraftResult>
  cancel: (requestId: string) => Promise<void>
}
