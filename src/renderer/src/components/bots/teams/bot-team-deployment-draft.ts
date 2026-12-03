import type { BotAgent } from '../../../../../shared/bot-types'
import {
  BotTeamDraftSchema,
  type BotTeamDraft
} from '../../../../../shared/bots/bot-team-deployment'
import type { BotTeamPresetConfig } from '../../../../../shared/bots/bot-team-library'
import type { BotTeamPresetId } from '../../../../../shared/bots/bot-team-presets'
import { botTeamTargetSnapshot } from '../../../../../shared/bots/bot-team-target'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import type { BotTeamMemberTargets } from './BotTeamMemberPreferences'

export function reviewableBotTeamDraft({
  config,
  projectGroupId,
  builtInPreset,
  single,
  agents,
  defaultAgent,
  destinations,
  memberTargets
}: {
  config: BotTeamPresetConfig
  projectGroupId: string
  builtInPreset?: BotTeamPresetId
  single?: boolean
  agents: readonly BotAgent[]
  defaultAgent?: BotAgent
  destinations: readonly BotProjectGroupOption[]
  memberTargets: Readonly<Record<string, BotTeamMemberTargets>>
}): BotTeamDraft | undefined {
  const members = config.members.map((member) => {
    const choices = memberTargets[member.id]
    const target = (field: 'home' | 'sidebar') => {
      if (member.preferences?.[field] !== 'choose') {
        return undefined
      }
      const selected = destinations.find(({ value }) => value.id === choices?.[field])
      return selected && botTeamTargetSnapshot(selected.group)
    }
    return {
      ...member,
      agent: member.agent ?? defaultAgent,
      installBundledSkills: choices?.installBundledSkills || undefined,
      homeTarget: target('home'),
      sidebarTarget: target('sidebar')
    }
  })
  const draft = BotTeamDraftSchema.safeParse({
    preset: single ? 'custom-single' : 'custom',
    builtInPreset,
    automations: config.automations,
    name: single ? members[0]?.name : config.name,
    projectGroupId,
    members
  })
  if (
    draft.success &&
    draft.data.members.every(
      (member) =>
        agents.includes(member.agent) &&
        (!member.assets?.skills?.some((skill) => skill.kind === 'bundled') ||
          member.installBundledSkills) &&
        (member.preferences?.home !== 'choose' || member.homeTarget) &&
        (member.preferences?.sidebar !== 'choose' || member.sidebarTarget)
    )
  ) {
    return draft.data
  }
  return undefined
}
