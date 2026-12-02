import { isAgentChatPermissionMode } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import {
  normalizeBotProjectGroups,
  type BotProjectGroupRef
} from '../../shared/bots/bot-project-groups'
import {
  isCustomBotTeam,
  isSingleBotDeployment,
  presetTeamMemberMatches,
  teamMemberSoul,
  type BotTeamDeployment,
  type BotTeamDraft,
  type BotTeamMemberDraft,
  type BotTeamReview
} from '../../shared/bots/bot-team-deployment'
import type { Bot } from '../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { InvalidArgumentError } from '../runtime/rpc/core'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { confirmLinkedSkillFiles, type ReviewedTeamSkills } from './bot-team-reviewed-skills'
import { buildTeamAssetFiles } from './bot-team-assets'

function memberPermission(
  draft: BotTeamDraft,
  member: BotTeamMemberDraft,
  permissions?: BotTeamReview['permissions']
): Bot['permissionMode'] {
  if (!isCustomBotTeam(draft.preset)) {
    return 'ask'
  }
  const accepted = permissions?.[member.id]
  return isAgentChatPermissionMode(accepted) ? accepted : member.permissionMode
}

export async function createDeploymentMembers(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft,
  id: string,
  assertTarget: () => void,
  permissions?: BotTeamReview['permissions'],
  linkedSkills?: ReviewedTeamSkills
): Promise<Bot[]> {
  const custom = isCustomBotTeam(draft.preset)
  const bots: Bot[] = []
  for (const member of draft.members) {
    assertTarget()
    const groupId = memberProjectId(draft, member, 'home')
    const links = linkedSkills?.get(member.id)
    if (
      links?.length &&
      runtime.bots.list().some((bot) => presetTeamMemberMatches(bot, id, member.id))
    ) {
      await confirmLinkedSkillFiles(links)
      assertTarget()
    }
    bots.push(
      await runtime.bots.create(
        {
          name: member.name,
          agent: member.agent,
          launch: member.launch,
          permissionMode: memberPermission(draft, member, permissions),
          projectGroupScope: groupId
            ? { groupId, executionHostId: LOCAL_EXECUTION_HOST_ID }
            : custom
              ? null
              : undefined
        },
        {
          presetTeam: { deploymentId: id, roleId: member.id, tools: member.tools ?? 'ask' },
          teamPreferences: member.preferences,
          teamFiles: member.assets && buildTeamAssetFiles(member.assets),
          ...(links?.length
            ? { smartSkills: links.map(({ skill }) => skill), teamSkillLinks: links }
            : {}),
          soul: teamMemberSoul(member)
        },
        isSingleBotDeployment(draft.preset) || custom ? assertTarget : undefined
      )
    )
  }
  return bots
}

export function assertDeploymentMembers(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft,
  id: string,
  botIds: readonly string[],
  permissions?: BotTeamReview['permissions']
): void {
  const saved = runtime.bots.list()
  for (const [index, member] of draft.members.entries()) {
    const bot = saved.find((entry) => entry.id === botIds[index])
    if (
      !bot ||
      !presetTeamMemberMatches(bot, id, member.id) ||
      bot.name !== member.name ||
      bot.agent !== member.agent ||
      bot.presetTeam?.tools !== (member.tools ?? 'ask') ||
      bot.permissionMode !== memberPermission(draft, member, permissions) ||
      (isCustomBotTeam(draft.preset) && !matchesMemberPreferences(draft, bot, member)) ||
      JSON.stringify(bot.launch) !== JSON.stringify(member.launch)
    ) {
      throw new InvalidArgumentError(
        `The saved role “${member.name}” changed before deployment completed.`
      )
    }
  }
}

function memberProjectId(
  draft: BotTeamDraft,
  member: BotTeamDraft['members'][number],
  field: 'home' | 'sidebar'
): string | undefined {
  if (member.preferences?.[field] === 'choose') {
    return (field === 'home' ? member.homeTarget : member.sidebarTarget)?.id
  }
  if (member.preferences?.[field] === 'target' || draft.preset === 'single') {
    return draft.projectGroupId
  }
  return undefined
}

export async function persistSidebarProjects(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft,
  botIds: readonly string[]
): Promise<void> {
  if (!isCustomBotTeam(draft.preset)) {
    return
  }
  const placements = draft.members.flatMap<{ key: string; group: BotProjectGroupRef }>(
    (member, index) => {
      const id = memberProjectId(draft, member, 'sidebar')
      const key = `${LOCAL_EXECUTION_HOST_ID}\u0000${botIds[index]}`
      return id ? [{ key, group: { id, hostId: LOCAL_EXECUTION_HOST_ID } }] : []
    }
  )
  if (!placements.length) {
    return
  }
  const store = runtime.requireStore()
  if (!store.getUI || !store.updateUI || !store.flushPendingOrThrowAsync) {
    throw new Error('This profile cannot save Bot sidebar placement.')
  }
  const current = normalizeBotProjectGroups(store.getUI().botProjectGroups)
  const additions = placements.filter(({ key }) => !current.assignments[key])
  if (additions.length) {
    store.updateUI({
      botProjectGroups: {
        ...current,
        assignments: {
          ...current.assignments,
          ...Object.fromEntries(additions.map(({ key, group }) => [key, group]))
        }
      }
    })
  }
  await store.flushPendingOrThrowAsync({ drainToStableGeneration: false })
}

export function sidebarAssignmentsForDeployment(
  runtime: OrcaRuntimeService,
  result: BotTeamDeployment
): BotTeamDeployment {
  const assignments = runtime.requireStore().getUI?.().botProjectGroups?.assignments
  if (!assignments) {
    return result
  }
  const entries = result.bots.flatMap((bot) => {
    const placement = assignments[`${bot.hostId}\u0000${bot.id}`]
    return placement ? [[bot.id, placement] as const] : []
  })
  return entries.length ? { ...result, sidebarAssignments: Object.fromEntries(entries) } : result
}

function matchesMemberPreferences(
  draft: BotTeamDraft,
  bot: Bot,
  member: BotTeamDraft['members'][number]
): boolean {
  const preferences = member.preferences
  const expectedHome = memberProjectId(draft, member, 'home')
  const home = bot.projectGroupScope
  return (
    (expectedHome
      ? typeof home === 'object' &&
        home?.groupId === expectedHome &&
        home.executionHostId === LOCAL_EXECUTION_HOST_ID
      : home === null) &&
    (preferences?.routeWorkersByTaskWorkspace === undefined ||
      bot.routeWorkersByTaskWorkspace === preferences.routeWorkersByTaskWorkspace) &&
    (preferences?.itemsStale === undefined || bot.itemsStale === preferences.itemsStale) &&
    (!preferences?.notifications ||
      JSON.stringify(bot.notifications) === JSON.stringify(preferences.notifications)) &&
    (!preferences?.lookAround ||
      (bot.lookAround?.on === preferences.lookAround.on &&
        bot.lookAround.every === preferences.lookAround.every &&
        bot.lookAround.focus === preferences.lookAround.focus &&
        bot.lookAround.weekdaysOnly === preferences.lookAround.weekdaysOnly)) &&
    (!preferences?.tidyUp ||
      (bot.tidyUp?.on === preferences.tidyUp.on && bot.tidyUp.every === preferences.tidyUp.every))
  )
}
