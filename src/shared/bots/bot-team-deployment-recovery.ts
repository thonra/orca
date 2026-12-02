import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_GROUP_MAX_MEMBERS } from './bot-group-record-schema'
import { BotTeamTargetSchema, type BotTeamTarget } from './bot-team-target'

export const BotTeamRecoverySelectionSchema = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    placements: z
      .array(
        z.strictObject({
          roleId: z.string().min(1).max(128),
          field: z.enum(['home', 'sidebar']),
          target: BotTeamTargetSchema.nullable()
        })
      )
      .max(BOT_GROUP_MAX_MEMBERS * 2)
  })
)

export const BotTeamRecoveryConfirmationSchema = lazyZodSchema(() =>
  BotTeamRecoverySelectionSchema.extend({ key: z.string().regex(/^[0-9a-f]{64}$/) })
)

export type BotTeamRecoverySelection = z.infer<typeof BotTeamRecoverySelectionSchema>
export type BotTeamRecoveryConfirmation = z.infer<typeof BotTeamRecoveryConfirmationSchema>
export type BotTeamRecoveryPlacement = BotTeamRecoverySelection['placements'][number]
export type BotTeamRecoveryDetails = {
  name: string
  target: BotTeamTarget | null
  savedBotNames: string[]
  groupSaved: boolean
  placements: {
    roleId: string
    field: BotTeamRecoveryPlacement['field']
    name: string
    previous: BotTeamTarget
    current: BotTeamTarget | null
  }[]
}
