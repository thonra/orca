import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_GROUP_MAX_MEMBERS } from './bot-group-record-schema'
import { BotTeamTargetSchema } from './bot-team-target'
import type { BotTeamSkillLinkReview } from './bot-team-assets'

export const BotTeamRecoverySelectionSchema = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    placements: z
      .array(
        z.strictObject({
          memberIndex: z
            .number()
            .int()
            .min(0)
            .max(BOT_GROUP_MAX_MEMBERS - 1),
          field: z.enum(['home', 'sidebar']),
          target: BotTeamTargetSchema.nullable()
        })
      )
      .max(BOT_GROUP_MAX_MEMBERS * 2)
  })
)

export const BotTeamRecoveryConfirmationSchema = lazyZodSchema(() =>
  BotTeamRecoverySelectionSchema.extend({
    key: z.string().regex(/^[0-9a-f]{64}$/),
    approvedSkillLinks: z.array(z.string().min(1).max(2_048)).max(64).optional()
  })
)

export type BotTeamRecoverySelection = z.infer<typeof BotTeamRecoverySelectionSchema>
export type BotTeamRecoveryConfirmation = z.infer<typeof BotTeamRecoveryConfirmationSchema>
export type BotTeamRecoveryPlacement = BotTeamRecoverySelection['placements'][number]
export type BotTeamRecoveryProgress = {
  name: string
  members: { name: string; state: 'saved' | 'pending' }[]
  groupSaved: boolean
  requiresAutomationConditionSetup?: true
}
export type BotTeamRecoveryDetails = BotTeamRecoveryProgress & {
  targetName: string | null
  placements: {
    memberIndex: number
    field: BotTeamRecoveryPlacement['field']
    name: string
    previousName: string
    currentTargetId: string | null
  }[]
}
export type BotTeamRecoveryReview = {
  key: string
  targetName: string
  progress: BotTeamRecoveryProgress
  skillLinks?: (Omit<BotTeamSkillLinkReview, 'roleId'> & { memberName: string })[]
}
