import * as z from 'zod'
import { BotNameSchema, BOT_AGENTS, type Bot } from '../bot-types'
import { agentChatPermissionModes } from '../agent-launch/permissions/agent-chat-permission-support'
import type { BotGroup } from './bot-group'
import type { BotProjectGroupRef } from './bot-project-groups'
import { BotLaunchSchema } from './bot-launch'
import { BOT_TEAM_PRESET_IDS } from './bot-team-presets'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BotTeamTargetSchema, type BotTeamTarget } from './bot-team-target'
import { BotTeamPresetMemberSchema } from './bot-team-library'
import { BOT_GROUP_MAX_MEMBERS } from './bot-group-record-schema'
import type { BotTeamSkillLinkReview } from './bot-team-assets'
import { BotTeamAutomationRulesSchema } from './bot-team-automation-rules'
import type { LOCAL_EXECUTION_HOST_ID } from '../execution-host/execution-host'

export const BotTeamPresetChoice = lazyZodSchema(() => z.enum([...BOT_TEAM_PRESET_IDS, 'single']))

const BotTeamMemberDraftSchema = lazyZodSchema(() =>
  BotTeamPresetMemberSchema.extend({
    agent: z.enum(BOT_AGENTS),
    launch: BotLaunchSchema.optional(),
    tools: z.enum(['ask', 'reply-only']).optional(),
    installBundledSkills: z.boolean().optional(),
    homeTarget: BotTeamTargetSchema.optional(),
    sidebarTarget: BotTeamTargetSchema.optional()
  })
)

export const BotTeamDraftSchema = lazyZodSchema(() =>
  z.strictObject({
    projectGroupId: z.string().min(1).max(128),
    preset: z.union([BotTeamPresetChoice, z.enum(['custom', 'custom-single'])]),
    builtInPreset: z.enum(BOT_TEAM_PRESET_IDS).optional(),
    automations: BotTeamAutomationRulesSchema.optional(),
    name: BotNameSchema,
    members: z.array(BotTeamMemberDraftSchema).min(1).max(BOT_GROUP_MAX_MEMBERS)
  })
)

const reviewKey = () => z.string().regex(/^[0-9a-f]{64}$/)

export const BotTeamDeploySchema = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    reviewKey: reviewKey(),
    draft: BotTeamDraftSchema,
    approvedOutsideSkills: z.array(z.string().min(1).max(2_048)).max(64).optional()
  })
)
export const BotTeamDeploymentIdSchema = lazyZodSchema(() => z.strictObject({ id: z.uuid() }))

export type BotTeamDraft = z.infer<typeof BotTeamDraftSchema>
export type BotTeamMemberDraft = z.infer<typeof BotTeamMemberDraftSchema>
export type BotTeamDeploy = z.infer<typeof BotTeamDeploySchema>
export type BotTeamDeploymentRef = { hostId: typeof LOCAL_EXECUTION_HOST_ID; deploymentId: string }
export type BotTeamDeployment = {
  group: BotGroup | null
  bots: Bot[]
  sidebarAssignments?: Readonly<Record<string, BotProjectGroupRef>>
  createdSingle?: true
}
export type BotTeamReview = {
  key: string
  target: BotTeamTarget
  draft: BotTeamDraft
  permissions?: Record<string, string>
  skillLinks?: BotTeamSkillLinkReview[]
}

export function isSingleBotDeployment(preset: BotTeamDraft['preset']): boolean {
  return preset === 'single' || preset === 'custom-single'
}

export function isCustomBotTeam(preset: BotTeamDraft['preset']): boolean {
  return preset === 'custom' || preset === 'custom-single'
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
  const paragraphs = [`# ${name}`, purpose, soul].filter(Boolean)
  return `${paragraphs.join('\n\n')}\n`
}

export function presetTeamMemberMatches(bot: Bot, deploymentId: string, roleId: string): boolean {
  return bot.presetTeam?.deploymentId === deploymentId && bot.presetTeam.roleId === roleId
}
