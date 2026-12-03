import * as z from 'zod'
import { AGENT_CHAT_PERMISSION_MODES } from '../agent-launch/permissions/agent-chat-permission-mode'
import {
  BOT_AGENTS,
  BotItemsStaleSchema,
  BotNameSchema,
  BotNotificationsSchema
} from '../bot-types'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_GROUP_MAX_MEMBERS } from './bot-group-record-schema'
import { BotLaunchSchema } from './bot-launch'
import { LOOK_AROUND_EVERY_CHOICES, LOOK_AROUND_FOCUS_MAX_LENGTH } from './bot-look-around'
import { BOT_PURPOSE_MAX_LENGTH } from './bot-proposal'
import { BOT_TEAM_PRESET_IDS } from './bot-team-presets'
import { TIDY_UP_EVERY_CHOICES } from './bot-tidy-up'
import { BotTeamAssetsSchema } from './bot-team-assets'
import { BotTeamConnectionRequirementsSchema } from './bot-team-connection-requirements'
import { BotTeamPresentationSchema } from './bot-team-presentation'
import { BotTeamAutomationRulesSchema } from './bot-team-automation-rules'

export const BOT_TEAM_SOUL_LIMIT = 6000
export const BOT_TEAM_PROJECT_INTENTS = ['target', 'choose', 'none'] as const
export type BotTeamProjectIntent = (typeof BOT_TEAM_PROJECT_INTENTS)[number]

export const BotTeamPreferencesSchema = lazyZodSchema(() =>
  z.strictObject({
    routeWorkersByTaskWorkspace: z.boolean().optional(),
    itemsStale: BotItemsStaleSchema.optional(),
    home: z.enum(BOT_TEAM_PROJECT_INTENTS).optional(),
    sidebar: z.enum(BOT_TEAM_PROJECT_INTENTS).optional(),
    notifications: BotNotificationsSchema.strict().optional(),
    lookAround: z
      .strictObject({
        on: z.boolean(),
        every: z.enum(LOOK_AROUND_EVERY_CHOICES),
        weekdaysOnly: z.boolean(),
        focus: z.string().max(LOOK_AROUND_FOCUS_MAX_LENGTH)
      })
      .optional(),
    tidyUp: z.strictObject({ on: z.boolean(), every: z.enum(TIDY_UP_EVERY_CHOICES) }).optional()
  })
)

export const BotTeamPresetMemberSchema = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().regex(/^[a-z0-9-]{1,64}$/),
    name: BotNameSchema,
    purpose: z.string().trim().max(BOT_PURPOSE_MAX_LENGTH),
    soul: z.string().trim().max(BOT_TEAM_SOUL_LIMIT),
    agent: z.enum(BOT_AGENTS).optional(),
    launch: BotLaunchSchema.optional(),
    permissionMode: z.enum(AGENT_CHAT_PERMISSION_MODES).optional(),
    tools: z.literal('reply-only').optional(),
    assets: BotTeamAssetsSchema.optional(),
    presentation: BotTeamPresentationSchema.optional(),
    preferences: BotTeamPreferencesSchema.optional(),
    connections: BotTeamConnectionRequirementsSchema.optional()
  })
)

export const BotTeamPresetConfigSchema = lazyZodSchema(() =>
  z
    .strictObject({
      name: BotNameSchema,
      automations: BotTeamAutomationRulesSchema.optional(),
      members: z.array(BotTeamPresetMemberSchema).min(1).max(BOT_GROUP_MAX_MEMBERS)
    })
    .refine(
      ({ members }) =>
        new Set(members.map(({ id }) => id)).size === members.length &&
        new Set(members.map(({ name }) => name.toLowerCase())).size === members.length,
      'Use a different name for each Bot.'
    )
)

export const BotTeamLibraryIdSchema = lazyZodSchema(() =>
  z.union([z.enum(BOT_TEAM_PRESET_IDS), z.uuid()])
)
export const SavedBotTeamPresetSchema = lazyZodSchema(() =>
  z.strictObject({
    id: BotTeamLibraryIdSchema,
    revision: z.uuid(),
    config: BotTeamPresetConfigSchema
  })
)
export const SaveBotTeamPresetSchema = lazyZodSchema(() =>
  z.strictObject({
    id: BotTeamLibraryIdSchema.optional(),
    revision: z.uuid().nullable(),
    config: BotTeamPresetConfigSchema
  })
)
export const RestoreBotTeamPresetSchema = lazyZodSchema(() =>
  z.strictObject({ id: z.enum(BOT_TEAM_PRESET_IDS), revision: z.uuid() })
)
export const BotTeamGroupSnapshotSchema = lazyZodSchema(() =>
  z.strictObject({ groupId: z.string().min(1).max(128) })
)

export type BotTeamPreferences = z.infer<typeof BotTeamPreferencesSchema>
export type BotTeamPresetMember = z.infer<typeof BotTeamPresetMemberSchema>
export type BotTeamPresetConfig = z.infer<typeof BotTeamPresetConfigSchema>
export type SavedBotTeamPreset = z.infer<typeof SavedBotTeamPresetSchema>

export type BotTeamGroupSnapshot = {
  config: BotTeamPresetConfig
  revision: number
  mcpChoices?: Record<string, string[]>
}

export function botTeamBuiltInPermissions(
  tools: 'ask' | 'reply-only' = 'ask',
  toolsLocked = false
): Pick<BotTeamPresetMember, 'agent' | 'permissionMode' | 'tools'> {
  if (tools === 'reply-only') {
    return { agent: 'claude', permissionMode: 'ask', tools }
  }
  return toolsLocked ? { permissionMode: 'ask' } : {}
}
