import * as z from 'zod'
import { BotNameSchema, BOT_AGENTS, type Bot } from '../bot-types'
import { agentChatPermissionModes } from '../agent-launch/permissions/agent-chat-permission-support'
import type { BotGroup } from './bot-group'
import { BotLaunchSchema } from './bot-launch'
import { BOT_TEAM_PRESET_IDS } from './bot-team-presets'
import { BOT_PURPOSE_MAX_LENGTH } from './bot-proposal'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { BotTeamTarget } from './bot-team-target'

export const BOT_TEAM_SOUL_LIMIT = 6000

export const BotTeamPresetChoice = lazyZodSchema(() => z.enum([...BOT_TEAM_PRESET_IDS, 'single']))

const BotTeamMemberDraftSchema = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().regex(/^[a-z-]{1,32}$/),
    name: BotNameSchema,
    purpose: z.string().trim().min(1).max(BOT_PURPOSE_MAX_LENGTH),
    soul: z.string().trim().min(1).max(BOT_TEAM_SOUL_LIMIT),
    agent: z.enum(BOT_AGENTS),
    launch: BotLaunchSchema.optional(),
    tools: z.enum(['ask', 'reply-only'])
  })
)

export const BotTeamDraftSchema = lazyZodSchema(() =>
  z.strictObject({
    projectGroupId: z.string().min(1).max(128),
    preset: BotTeamPresetChoice,
    name: BotNameSchema,
    members: z.array(BotTeamMemberDraftSchema).min(1).max(3)
  })
)

const reviewKey = () => z.string().regex(/^[0-9a-f]{64}$/)

export const BotTeamDeploySchema = lazyZodSchema(() =>
  z.strictObject({ id: z.uuid(), reviewKey: reviewKey(), draft: BotTeamDraftSchema })
)
export const BotTeamDeploymentIdSchema = lazyZodSchema(() => z.strictObject({ id: z.uuid() }))

export type BotTeamDraft = z.infer<typeof BotTeamDraftSchema>
export type BotTeamMemberDraft = z.infer<typeof BotTeamMemberDraftSchema>
export type BotTeamDeploy = z.infer<typeof BotTeamDeploySchema>
export type BotTeamDeployment = { group: BotGroup | null; bots: Bot[]; createdSingle?: true }
export type BotTeamReview = {
  key: string
  target: BotTeamTarget
  draft: BotTeamDraft
}

export function canUseTeamPermission(
  agent: string,
  tools: BotTeamMemberDraft['tools'] = 'ask'
): boolean {
  return tools === 'reply-only'
    ? agent === 'claude'
    : agentChatPermissionModes(agent)?.modes.includes('ask') === true
}

export function assertBotReplyOnlyAgent(bot: Bot | null, agent: string): void {
  if (bot?.presetTeam?.tools === 'reply-only' && !canUseTeamPermission(agent, 'reply-only')) {
    throw new Error(
      'Choose Claude for this reply-only bot. This agent cannot disable its tools before launch.'
    )
  }
}

export function teamMemberSoul({ name, purpose, soul }: BotTeamMemberDraft): string {
  return `# ${name}\n\n${purpose}\n\n${soul}\n`
}

export function presetTeamMemberMatches(bot: Bot, deploymentId: string, roleId: string): boolean {
  return bot.presetTeam?.deploymentId === deploymentId && bot.presetTeam.roleId === roleId
}
