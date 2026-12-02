import {
  webhookFiltersProblem,
  webhookRuleBytes
} from '../../../cloud/packages/connector-contract/src/webhook-matcher'
import { redactWebhookKeys } from '../../../cloud/packages/connector-contract/src/webhook-names'
import type { AutomationWebhookTrigger } from '../../shared/automation-event-triggers'
import {
  WEBHOOK_FILTER_LIMITS,
  WebhookWhereSchema,
  type WebhookFilters,
  type WebhookWhere
} from '../../shared/connector-webhook-contract'
import type { BotTeamAutomationEvent } from '../../shared/bots/bot-team-automation-rules'
import { redactBotText, scanBotText } from '../../shared/bots/bot-text-scan'

type PortableWebhookFields = Pick<
  BotTeamAutomationEvent,
  'where' | 'textContains' | 'subjectFrom' | 'subject' | 'requiresConditionSetup'
>

const explicitRoot = /^(body|headers)(?:$|\.|\[)/
const eventHeaders = new Set([
  'headers.ce-type',
  'headers.x-event-key',
  'headers.x-github-event',
  'headers.x-gitlab-event',
  'headers.x-sentry-hook-resource'
])
const privateField =
  /^(?:id|authorization|cookies?|session|credentials?|api(?:key|token)|auth(?:key|token)|access(?:key|token)|refresh(?:key|token)|privatekey|token|secret|signature|password|passwd|passphrase|project(?:id|ref|key|uuid)|webhook(?:id|url|key)|(?:account|actor|bot|call|channel|connector|executionhost|host|installation|org|organization|owner|repo|repository|team|tenant|user|workspace)(?:id|ref|key|name|slug|uuid)?)(?:s)?$/
const boundValue =
  /\b(?:wh_[A-Za-z0-9]{16}|call_[A-Za-z0-9]{20}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\b|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\b(?:slack|linear|github|workspace|webhook):[^\s]+/i

function portablePath(path: string): boolean {
  if (!portableText(path)) {
    return false
  }
  if (path.startsWith('headers')) {
    return eventHeaders.has(path.toLowerCase())
  }
  return (
    /^body(?:$|\.|\[)/.test(path) &&
    !(path.match(/[^.[\]]+/g) ?? []).some((part) =>
      privateField.test(part.toLowerCase().replace(/[^a-z0-9]/g, ''))
    )
  )
}

function portableText(text: string | undefined): boolean {
  return (
    text === undefined ||
    (!boundValue.test(text) &&
      redactWebhookKeys(text) === text &&
      redactBotText(text).text === text &&
      !scanBotText(text).some(({ kind }) => kind === 'secret' || kind === 'hidden-unicode'))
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

export function snapshotWebhookConditions(rule: AutomationWebhookTrigger): PortableWebhookFields {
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
