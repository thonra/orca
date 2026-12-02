import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { automationEventKind, MAX_AUTOMATION_EVENT_TRIGGERS } from '../automation-event-triggers'
import { MAX_MINUTES_BEFORE } from '../automation-google-triggers'
import { isValidAutomationSchedule } from '../automations/scheduling/automation-schedule-parsing'
import { BotAgentSetupSchema } from './bot-agent-setup'
import { WEBHOOK_FILTER_LIMITS, WebhookWhereSchema } from '../connector-webhook-contract'

export const BOT_TEAM_AUTOMATION_LIMIT = 32
export const BOT_TEAM_AUTOMATION_RESULTS = [
  'chat',
  'none',
  'thread',
  'slack-channel',
  'linear-issue'
] as const

const PortableEventSchema = lazyZodSchema(() =>
  z
    .strictObject({
      id: z.uuid(),
      source: z.enum(['slack', 'github', 'linear', 'webhook', 'gmail', 'calendar']),
      event: z.string().max(64),
      textContains: z.string().max(200).optional(),
      minutesBefore: z.number().int().min(0).max(MAX_MINUTES_BEFORE).optional(),
      where: z.array(WebhookWhereSchema).max(WEBHOOK_FILTER_LIMITS.maxWhere).optional(),
      subjectFrom: z.string().min(1).max(WEBHOOK_FILTER_LIMITS.maxPathLength).optional(),
      subject: z.string().min(1).max(WEBHOOK_FILTER_LIMITS.maxValueLength).optional(),
      requiresConditionSetup: z.literal(true).optional()
    })
    .refine(
      ({ source, event }) => automationEventKind(source, event) !== null,
      'Choose a supported event.'
    )
    .refine(
      ({ source, minutesBefore }) => minutesBefore === undefined || source === 'calendar',
      'Use a time offset with a calendar event.'
    )
    .refine(
      ({ source, textContains }) => source !== 'calendar' || textContains === undefined,
      'Use a text filter with a text event.'
    )
    .refine(
      ({ source, where, subjectFrom, subject, requiresConditionSetup }) =>
        source === 'webhook' ||
        (where === undefined &&
          subjectFrom === undefined &&
          subject === undefined &&
          requiresConditionSetup === undefined),
      'Use payload conditions with a webhook event.'
    )
)

export const BotTeamAutomationRuleSchema = lazyZodSchema(() =>
  z
    .strictObject({
      id: z.uuid(),
      roleId: z.string().min(1).max(64),
      title: z.string().trim().min(1).max(200),
      prompt: z.string().trim().min(1).max(20_000),
      schedule: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .refine(isValidAutomationSchedule, 'Choose a supported recurring schedule.')
        .optional(),
      timezone: z.string().trim().min(1).max(64).optional(),
      events: z
        .array(PortableEventSchema)
        .max(MAX_AUTOMATION_EVENT_TRIGGERS)
        .refine(
          (events) => new Set(events.map(({ id }) => id)).size === events.length,
          'Use a different ID for each event.'
        )
        .optional(),
      runsIn: z.enum(['new', 'chat']),
      results: z.enum(BOT_TEAM_AUTOMATION_RESULTS),
      wake: z.boolean(),
      agentSetup: BotAgentSetupSchema.optional()
    })
    .refine((rule) => Boolean(rule.schedule || rule.events?.length), 'Choose a schedule or event.')
    .refine(
      (rule) => rule.runsIn !== 'chat' || !rule.agentSetup,
      'Choose a new conversation for a separate launch setup.'
    )
    .refine(
      (rule) => rule.results !== 'thread' || Boolean(rule.events?.length),
      'Thread results require an event.'
    )
)

export const BotTeamAutomationRulesSchema = lazyZodSchema(() =>
  z.array(BotTeamAutomationRuleSchema).max(BOT_TEAM_AUTOMATION_LIMIT)
)

export type BotTeamAutomationRule = z.infer<typeof BotTeamAutomationRuleSchema>
export type BotTeamAutomationEvent = z.infer<typeof PortableEventSchema>

export function teamAutomationNeedsBinding(rule: BotTeamAutomationRule): boolean {
  return Boolean(rule.events?.length) || (rule.results !== 'chat' && rule.results !== 'none')
}
