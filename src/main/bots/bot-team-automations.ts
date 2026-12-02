import { createHash, randomUUID } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import type { BotTeamDraft, BotTeamMemberDraft } from '../../shared/bots/bot-team-deployment'
import type { Automation } from '../../shared/automations/automation-definition'
import {
  BotTeamAutomationRuleSchema,
  teamAutomationNeedsBinding,
  type BotTeamAutomationRule
} from '../../shared/bots/bot-team-automation-rules'
import { botPackageResults } from '../../shared/bots/bot-package'
import { botLaunchFromChoices } from '../../shared/bots/bot-launch'
import { hasAutomationSchedule } from '../../shared/automation-event-triggers'
import { withoutIgnoredRruleParts } from '../../shared/automations/scheduling/automation-schedule-parsing'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { assertPortableTeamLaunch, assertPortableTeamText } from './bot-team-portable-text'
import { portableWebhookConditions, snapshotWebhookConditions } from './bot-team-webhook-conditions'

export function assertPortableTeamAutomations(
  members: readonly Pick<BotTeamMemberDraft, 'id' | 'name' | 'tools'>[],
  rules: readonly BotTeamAutomationRule[] | undefined
): void {
  const byMember = new Map(members.map((member) => [member.id, member]))
  const seen = new Set<string>()
  for (const rule of rules ?? []) {
    const member = byMember.get(rule.roleId)
    if (!member || seen.has(rule.id)) {
      throw new InvalidArgumentError(
        'Choose a team member and use a different ID for each automation.'
      )
    }
    if (member.tools === 'reply-only') {
      throw new InvalidArgumentError(
        `Choose a member other than reply-only Bot “${member.name}” for this automation.`
      )
    }
    if (rule.timezone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: rule.timezone }).format(0)
      } catch {
        throw new InvalidArgumentError(`Choose a valid time zone for “${rule.title}”.`)
      }
    }
    assertPortableTeamText(
      rule.title,
      rule.prompt,
      ...(rule.events ?? []).map(({ textContains }) => textContains ?? '')
    )
    if (
      rule.events?.some((event) => event.source === 'webhook' && !portableWebhookConditions(event))
    ) {
      throw new InvalidArgumentError(
        'Use valid, portable webhook payload conditions and re-enter account or credential filters when setting up the webhook.'
      )
    }
    assertPortableTeamLaunch(rule.agentSetup?.launch)
    seen.add(rule.id)
  }
}

export function snapshotTeamAutomations(
  automations: readonly Automation[],
  roleByBotId: ReadonlyMap<string, string>
): BotTeamAutomationRule[] {
  const rules: BotTeamAutomationRule[] = []
  for (const automation of automations) {
    const bot = automation.bot
    const roleId = bot && roleByBotId.get(bot.botId)
    if (!roleId || !bot || automation.once) {
      continue
    }
    const parsed = BotTeamAutomationRuleSchema.safeParse({
      id: randomUUID(),
      roleId,
      title: automation.name,
      prompt: automation.prompt,
      schedule: hasAutomationSchedule(automation)
        ? withoutIgnoredRruleParts(automation.rrule)
        : undefined,
      timezone: automation.timezoneExplicit ? automation.timezone : undefined,
      events: automation.on?.map((rule) => ({
        id: randomUUID(),
        source: rule.source,
        event: rule.event,
        ...(rule.source === 'webhook'
          ? snapshotWebhookConditions(rule)
          : {
              textContains:
                rule.source === 'gmail'
                  ? rule.subjectContains
                  : 'textContains' in rule
                    ? rule.textContains
                    : undefined
            }),
        ...(rule.source === 'calendar' ? { minutesBefore: rule.minutesBefore } : {})
      })),
      runsIn: bot.runsIn,
      results: botPackageResults(bot.resultsTo),
      wake: bot.letBotReact === true,
      ...(bot.agentSetup && bot.runsIn === 'new'
        ? {
            agentSetup: {
              agent: bot.agentSetup.agent,
              launch: bot.agentSetup.launch && botLaunchFromChoices(bot.agentSetup.launch)
            }
          }
        : {})
    })
    if (!parsed.success) {
      throw new InvalidArgumentError(
        'A source automation contains a rule that cannot be reused. Review it in Automations.'
      )
    }
    rules.push(parsed.data)
  }
  return rules
}

export function teamAutomationDraftsForRole(
  draft: BotTeamDraft,
  roleId: string
): BotTeamAutomationRule[] | undefined {
  const rules = draft.automations?.filter(
    (rule) => rule.roleId === roleId && teamAutomationNeedsBinding(rule)
  )
  return rules?.length ? rules : undefined
}

export async function createPausedTeamAutomations(
  runtime: OrcaRuntimeService,
  deploymentId: string,
  draft: BotTeamDraft,
  bots: readonly Bot[],
  requireTarget: () => void
): Promise<void> {
  for (const rule of draft.automations ?? []) {
    const schedule = rule.schedule
    if (!schedule || teamAutomationNeedsBinding(rule)) {
      continue
    }
    const bot = bots.find((candidate) => candidate.presetTeam?.roleId === rule.roleId)
    if (
      !bot ||
      bot.presetTeam?.deploymentId !== deploymentId ||
      bot.presetTeam.tools === 'reply-only'
    ) {
      throw new InvalidArgumentError(`The reviewed member for “${rule.title}” is unavailable.`)
    }
    requireTarget()
    await runtime.createAutomation(
      {
        creationKey: createHash('sha256')
          .update(JSON.stringify([deploymentId, rule.roleId, rule.id]))
          .digest('hex'),
        name: rule.title,
        prompt: rule.prompt,
        agentId: rule.agentSetup?.agent ?? bot.agent,
        bot: {
          botId: bot.id,
          runsIn: rule.runsIn,
          resultsTo: rule.results === 'chat' ? 'chat' : 'none',
          letBotReact: rule.wake,
          ...(rule.agentSetup ? { agentSetup: rule.agentSetup } : {})
        },
        rrule: schedule,
        dtstart: Date.now(),
        ...(rule.timezone ? { timezone: rule.timezone, timezoneExplicit: true } : {}),
        enabled: false
      },
      undefined,
      requireTarget
    )
  }
}
