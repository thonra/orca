import { createHmac } from 'node:crypto'
import {
  canUseTeamPermission,
  isCustomBotTeam,
  isSingleBotDeployment,
  presetTeamMemberMatches,
  type BotTeamDraft,
  type BotTeamReview
} from '../../shared/bots/bot-team-deployment'
import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import {
  BOT_TEAM_PRESETS,
  requiresAskTeamRole,
  requiresReplyOnlyTeamRole,
  SINGLE_BOT_ROLE_ID,
  type BotTeamRole
} from '../../shared/bots/bot-team-presets'
import { botLaunchSeedOptions } from '../../shared/bots/bot-launch'
import { supportedStructuredSeedOptions } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { hostBotAgentChoices } from '../runtime/rpc/methods/bots-agent-choices'
import { agentChatPermissionModes } from '../../shared/agent-launch/permissions/agent-chat-permission-support'
import { newChatPermissionModeForSettings } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { lookAroundSupported } from '../../shared/bots/bot-look-around'
import { tidyUpSupported } from '../../shared/bot-types'
import { assertPortableTeamLaunch, assertPortableTeamText } from './bot-team-portable-text'
import { assertPortableTeamAutomations } from './bot-team-automations'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'
import { resolveTeamAssetSkills, teamAssetText } from './bot-team-assets'
import { runtimeBotGroups } from './bot-group-runtime'
import type {
  ReviewedSkillLink,
  ReviewedTeamSkills,
  TeamSkillRevisions
} from './bot-team-reviewed-skills'
import { normalizeTeamPresentation } from './bot-team-presentation'

export function botTeamReviewKey(
  secret: Buffer,
  target: BotTeamTarget,
  draft: BotTeamDraft,
  permissions?: BotTeamReview['permissions'],
  skillRevisions?: TeamSkillRevisions
): string {
  const review = permissions ? [target, draft, permissions] : [target, draft]
  return createHmac('sha256', secret)
    .update(JSON.stringify(skillRevisions ? [...review, skillRevisions] : review))
    .digest('hex')
}

export function checkBotTeamGroupName(runtime: OrcaRuntimeService, draft: BotTeamDraft): void {
  if (
    !isSingleBotDeployment(draft.preset) &&
    runtimeBotGroups(runtime)
      .store.list()
      .some(
        (group) =>
          group.projectGroupId === draft.projectGroupId &&
          group.name.toLowerCase() === draft.name.toLowerCase()
      )
  ) {
    throw new InvalidArgumentError(
      `This project group already has a bot group named “${draft.name}”.`
    )
  }
}

export function checkBotTeamMemberNames(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft,
  deploymentId?: string,
  retainedBots?: ReadonlyMap<string, string>
): void {
  const bots = runtime.bots.list()
  for (const member of draft.members) {
    if (retainedBots?.has(member.id)) {
      continue
    }
    const match = bots.find((bot) => bot.name.toLowerCase() === member.name.toLowerCase())
    if (match && (!deploymentId || !presetTeamMemberMatches(match, deploymentId, member.id))) {
      throw new InvalidArgumentError(
        `A bot named “${member.name}” already exists on this computer.`
      )
    }
  }
}

export function assertMemberProjectTargets(runtime: OrcaRuntimeService, draft: BotTeamDraft): void {
  for (const member of draft.members) {
    for (const [intent, target] of [
      [member.preferences?.home, member.homeTarget],
      [member.preferences?.sidebar, member.sidebarTarget]
    ] as const) {
      if ((intent === 'choose') !== Boolean(target)) {
        throw new InvalidArgumentError(`Choose the project groups for “${member.name}”.`)
      }
      if (target) {
        assertBotTeamTarget(runtime, target)
      }
    }
  }
}

export function botTeamPermissions(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft
): Record<string, string> | undefined {
  if (!isCustomBotTeam(draft.preset)) {
    return undefined
  }
  const settings = runtime.requireStore().getSettings()
  return Object.fromEntries(
    draft.members.map((member) => [
      member.id,
      member.tools === 'reply-only'
        ? 'ask'
        : (member.permissionMode ??
          newChatPermissionModeForSettings(member.agent, settings) ??
          'provider')
    ])
  )
}

export async function validateBotTeamDraft(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft,
  { groupSaved = false, accepted = false }: { groupSaved?: boolean; accepted?: boolean } = {}
): Promise<ReviewedTeamSkills> {
  const custom = isCustomBotTeam(draft.preset)
  assertPortableTeamText(draft.name)
  if (draft.preset === 'custom' || draft.preset === 'custom-single') {
    assertPortableTeamAutomations(draft.members, draft.automations)
    if (draft.preset === 'custom-single' && draft.members.length !== 1) {
      throw new InvalidArgumentError('A single Bot setup must have one Bot.')
    }
    assertMemberProjectTargets(runtime, draft)
  } else {
    const expected: readonly Pick<BotTeamRole, 'id' | 'tools' | 'toolsLocked'>[] =
      draft.preset === 'single'
        ? [{ id: SINGLE_BOT_ROLE_ID, tools: 'ask' }]
        : BOT_TEAM_PRESETS[draft.preset].roles
    if (
      draft.builtInPreset ||
      draft.automations?.length ||
      expected.length !== draft.members.length ||
      expected.some(
        (role, index) =>
          role.id !== draft.members[index].id ||
          (role.toolsLocked && draft.members[index].tools !== role.tools)
      ) ||
      draft.members.some(
        (member) =>
          !member.tools ||
          member.permissionMode ||
          member.preferences ||
          member.assets ||
          member.presentation ||
          member.installBundledSkills ||
          member.connections ||
          member.homeTarget ||
          member.sidebarTarget
      )
    ) {
      throw new InvalidArgumentError('The selected preset’s roles or tool restrictions changed.')
    }
  }
  const { agents, unavailable } = await hostBotAgentChoices(runtime)
  for (const rule of draft.automations ?? []) {
    const setup = rule.agentSetup
    if (!setup) {
      continue
    }
    const options = botLaunchSeedOptions(setup.launch) ?? {}
    const supported = supportedStructuredSeedOptions(setup.agent, options)
    if (
      !agents.includes(setup.agent) ||
      unavailable[setup.agent] ||
      Object.keys(setup.launch?.options ?? {}).some((key) => key === 'model' || !(key in supported))
    ) {
      throw new InvalidArgumentError(
        `Review the Agent and launch options for automation “${rule.title}”.`
      )
    }
  }
  const names = new Set<string>()
  const ids = new Set<string>()
  const linkedSkills = new Map<string, ReviewedSkillLink[]>()
  const target = botTeamTarget(runtime, draft.projectGroupId)
  for (const member of draft.members) {
    const name = member.name.toLowerCase()
    if (names.has(name) || ids.has(member.id)) {
      throw new InvalidArgumentError(
        `Use a different name for each bot. “${member.name}” is repeated.`
      )
    }
    names.add(name)
    ids.add(member.id)
    assertPortableTeamText(
      member.name,
      member.purpose,
      member.soul,
      member.preferences?.lookAround?.focus ?? '',
      normalizeTeamPresentation(member.presentation)?.intro ?? '',
      ...(member.connections?.tools ?? [])
    )
    assertPortableTeamLaunch(member.launch)
    if (
      requiresReplyOnlyTeamRole(draft.builtInPreset, member.id) &&
      member.tools !== 'reply-only'
    ) {
      throw new InvalidArgumentError(`The built-in role “${member.name}” must stay reply-only.`)
    }
    if (
      !accepted &&
      requiresAskTeamRole(draft.builtInPreset, member.id) &&
      member.permissionMode !== 'ask'
    ) {
      throw new InvalidArgumentError(`The built-in role “${member.name}” must stay on Ask.`)
    }
    if (member.tools === 'reply-only' && member.connections) {
      throw new InvalidArgumentError(`Remove connections from reply-only Bot “${member.name}”.`)
    }
    if (
      !agents.includes(member.agent) ||
      unavailable[member.agent] ||
      ((!custom || member.tools === 'reply-only') &&
        !canUseTeamPermission(member.agent, member.tools))
    ) {
      throw new InvalidArgumentError(
        member.tools === 'reply-only'
          ? `Choose Claude for “${member.name}”. Reply-only roles need an agent that disables tools before launch.`
          : `Choose an available agent for “${member.name}” that supports Ask permissions.`
      )
    }
    if (custom) {
      const assets = member.assets
      if (assets) {
        assertPortableTeamText(...teamAssetText(assets))
        if (assets.skills?.length && member.tools === 'reply-only') {
          throw new InvalidArgumentError(`Remove the Skills for reply-only Bot “${member.name}”.`)
        }
        if (
          assets.skills?.some((skill) => skill.kind === 'bundled') &&
          !member.installBundledSkills
        ) {
          throw new InvalidArgumentError(
            `Confirm the Skill installation for “${member.name}” before reviewing.`
          )
        }
        if (assets.skills?.length && !groupSaved) {
          if (!target) {
            throw new InvalidArgumentError('Choose an available project group on this computer.')
          }
          linkedSkills.set(member.id, await resolveTeamAssetSkills(runtime, member, target))
        }
      }
      if (
        member.tools === 'ask' ||
        (member.tools === 'reply-only' &&
          member.permissionMode &&
          member.permissionMode !== 'ask') ||
        (member.permissionMode &&
          !agentChatPermissionModes(member.agent)?.modes.includes(member.permissionMode))
      ) {
        throw new InvalidArgumentError(`Choose a supported permission mode for “${member.name}”.`)
      }
      if (
        member.tools === 'reply-only' &&
        (member.preferences?.lookAround?.on || member.preferences?.tidyUp?.on)
      ) {
        throw new InvalidArgumentError(
          `Turn off Look around and Memory upkeep for reply-only Bot “${member.name}”.`
        )
      }
      if (member.preferences?.lookAround?.on && !lookAroundSupported(member.agent)) {
        throw new InvalidArgumentError(
          `“${member.name}” uses an agent that does not support Look around. Turn it off or choose another agent.`
        )
      }
      if (member.preferences?.tidyUp?.on && !tidyUpSupported(member.agent)) {
        throw new InvalidArgumentError(
          `“${member.name}” uses an agent that does not support Memory upkeep. Turn it off or choose another agent.`
        )
      }
    }
    const options = botLaunchSeedOptions(member.launch) ?? {}
    const supported = supportedStructuredSeedOptions(member.agent, options)
    if (
      Object.keys(member.launch?.options ?? {}).some(
        (key) => key === 'model' || !(key in supported)
      )
    ) {
      throw new InvalidArgumentError(
        `Review the model options for “${member.name}”. This agent does not support one of them.`
      )
    }
  }
  return linkedSkills
}
