import {
  webhookFiltersProblem,
  webhookPathSteps,
  webhookRuleBytes
} from '../../../cloud/packages/connector-contract/src/webhook-matcher'
import { redactWebhookKeys } from '../../../cloud/packages/connector-contract/src/webhook-names'
import {
  WEBHOOK_FILTER_LIMITS,
  WebhookWhereSchema,
  type WebhookFilters,
  type WebhookWhere
} from '../../shared/connector-webhook-contract'
import type {
  BotTeamAutomationEvent,
  BotTeamAutomationRule
} from '../../shared/bots/bot-team-automation-rules'
import { teamCredentialLevel } from '../../shared/bots/bot-team-credentials'
import { scanBotText } from '../../shared/bots/bot-text-scan'

type PortableWebhookFields = Pick<
  BotTeamAutomationEvent,
  'where' | 'textContains' | 'subjectFrom' | 'subject' | 'requiresConditionSetup'
>

const explicitRoot = /^(body|headers)(?:$|\.|\[)/
const eventHeaders = new Set([
  'ce-type',
  'x-event-key',
  'x-github-event',
  'x-gitlab-event',
  'x-sentry-hook-resource'
])
const credentialField =
  /(?:authorization|cookies?|credentials?|secret(?:key|value)?s?|passwords?|passwd|passphrases?|privatekeys?|signatures?|(?:api|auth|access|refresh|oauth|bearer)key(?:id)?s?)$/
const credentialTokenField =
  /(?:^|access|account|api|auth|authentication|authorization|bearer|bot|client|connection|connector|credential|csrf|id|identity|installation|oauth|personal|refresh|security|service|session|user|webhook|xsrf)token(?:id|value)?s?$/
const bindingScope =
  /^(?:source|target|original|origin|remote|local|provider|github|gitlab|slack|linear|notion|google)+/
const bindingField =
  /^(?:id|project(?:id|ref|key|uuid)|webhook(?:id|url|key)|(?:account|actor|bot|call|channel|client|connection|connector|executionhost|host|installation|org|organization|owner|repo|repository|session|team|tenant|thread|user|workspace)(?:id|ref|key|name|slug|uuid)?)(?:s)?$/
const boundValue =
  /\b(?:wh_[A-Za-z0-9]{16}|call_[A-Za-z0-9]{20}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\b(?:slack|linear|github|workspace|webhook):[^\s]+/i

const addressQuery = /:\/\/[^\s?#"'`<>]*\?/

function portablePath(path: string): boolean {
  const steps = webhookPathSteps(path)
  if (!steps || !portableText(path)) {
    return false
  }
  const [root, ...parts] = steps
  if (root === 'headers') {
    return parts.length === 1 && typeof parts[0] === 'string' && eventHeaders.has(parts[0])
  }
  return parts.every((part) => {
    if (typeof part === 'number') {
      return true
    }
    const name = part.toLowerCase().replace(/[^a-z0-9]/g, '')
    return (
      !credentialField.test(name) &&
      !credentialTokenField.test(name) &&
      !bindingField.test(name.replace(bindingScope, ''))
    )
  })
}

function portableText(text: string | undefined): boolean {
  if (text === undefined) {
    return true
  }
  return (
    !boundValue.test(text) &&
    redactWebhookKeys(text) === text &&
    !addressQuery.test(text) &&
    teamCredentialLevel(text) !== 'secret' &&
    !scanBotText(text).some(({ kind }) => kind === 'hidden-unicode')
  )
}

function portableWhere(clause: WebhookWhere): boolean {
  return portablePath(clause.path) && (clause.values ?? []).every(portableText)
}

export function portableWebhookConditions({
  where,
  textContains,
  subjectFrom,
  subject
}: WebhookFilters): boolean {
  const filters = { where, textContains, subjectFrom, subject }
  return (
    webhookFiltersProblem(filters) === null &&
    webhookRuleBytes(filters) <= WEBHOOK_FILTER_LIMITS.maxRuleBytes &&
    (where ?? []).every(portableWhere) &&
    portableText(textContains) &&
    (subjectFrom === undefined || portablePath(subjectFrom)) &&
    portableText(subject)
  )
}

// Legacy stored payload fields can omit the body root.
function boundPath(path: string): string {
  return explicitRoot.test(path) ? path : `body.${path}`
}

export function snapshotWebhookConditions(rule: WebhookFilters): PortableWebhookFields {
  const where: WebhookWhere[] = []
  const source = Array.isArray(rule.where) ? rule.where : []
  let partial =
    Boolean(rule.pick?.length) || (rule.where !== undefined && !Array.isArray(rule.where))
  for (const clause of source) {
    const parsed = WebhookWhereSchema.safeParse(clause)
    if (parsed.success) {
      const condition = { ...parsed.data, path: boundPath(parsed.data.path) }
      if (portableWebhookConditions({ where: [...where, condition] })) {
        where.push(condition)
        continue
      }
    }
    partial = true
  }
  const fields: PortableWebhookFields = where.length ? { where } : {}
  if (rule.textContains !== undefined) {
    if (portableWebhookConditions({ ...fields, textContains: rule.textContains })) {
      fields.textContains = rule.textContains
    } else {
      partial = true
    }
  }
  if (rule.subjectFrom !== undefined || rule.subject !== undefined) {
    const subjectFrom = rule.subjectFrom !== undefined ? boundPath(rule.subjectFrom) : undefined
    if (portableWebhookConditions({ ...fields, subjectFrom, subject: rule.subject })) {
      fields.subjectFrom = subjectFrom
      fields.subject = rule.subject
    } else {
      partial = true
    }
  }
  return partial ? { ...fields, requiresConditionSetup: true } : fields
}

export function sanitizeStoredTeamWebhookConditions(
  rules: BotTeamAutomationRule[] | undefined
): BotTeamAutomationRule[] | undefined {
  let changed = false
  const sanitized = rules?.map((rule) => {
    let eventsChanged = false
    const events = rule.events?.map((event) => {
      if (event.source !== 'webhook' || portableWebhookConditions(event)) {
        return event
      }
      eventsChanged = true
      return {
        id: event.id,
        source: event.source,
        event: event.event,
        ...snapshotWebhookConditions(event),
        requiresConditionSetup: true as const
      }
    })
    changed ||= eventsChanged
    return eventsChanged ? { ...rule, events } : rule
  })
  return changed ? sanitized : rules
}
