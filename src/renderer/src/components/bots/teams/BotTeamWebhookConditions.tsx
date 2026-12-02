// @protected-copy scope=file
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import {
  WEBHOOK_FILTER_LIMITS,
  WEBHOOK_WHERE_OPS,
  type WebhookWhere
} from '../../../../../shared/connector-webhook-contract'
import type { BotTeamAutomationEvent } from '../../../../../shared/bots/bot-team-automation-rules'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'

type ConditionValue = { id: string; text: string }
type ConditionRow = Omit<WebhookWhere, 'values'> & { id: string; values: ConditionValue[] }

function valueInput(text = ''): ConditionValue {
  return { id: createNonSecureContextUuid(), text }
}

function conditionInput({ path, op, values }: WebhookWhere): ConditionRow {
  return { id: createNonSecureContextUuid(), path, op, values: (values ?? []).map(valueInput) }
}

export function BotTeamWebhookConditionNotice(): React.JSX.Element {
  const t = useTranslate()
  return (
    <p className="text-xs text-muted-foreground">
      {t(
        'bots.teams.webhookConditionsOmitted',
        'Re-enter the omitted webhook conditions when setting up this automation.'
      )}
    </p>
  )
}

export function BotTeamWebhookConditions({
  event,
  onChange
}: {
  event: BotTeamAutomationEvent
  onChange: (event: BotTeamAutomationEvent) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [where, setWhere] = useState(() => (event.where ?? []).map(conditionInput))
  const changeWhere = (next: ConditionRow[]): void => {
    setWhere(next)
    onChange({
      ...event,
      where: next.length
        ? next.map(({ path, op, values }) => ({
            path,
            op,
            values: values.length ? values.map(({ text }) => text) : undefined
          }))
        : undefined
    })
  }
  const changeClause = (clause: ConditionRow): void =>
    changeWhere(where.map((value) => (value.id === clause.id ? clause : value)))
  return (
    <details className="rounded-md border px-2 py-1.5">
      <summary className="cursor-pointer text-sm">
        {t('bots.teams.webhookConditions', 'Webhook payload conditions')}
      </summary>
      <div className="mt-2 grid gap-2">
        {event.requiresConditionSetup ? <BotTeamWebhookConditionNotice /> : null}
        {where.map((clause, index) => {
          const { id: field, values } = clause
          return (
            <fieldset key={field} className="grid gap-2 rounded-md border p-2">
              <legend className="sr-only">
                {t('bots.teams.webhookConditionNumber', 'Condition {{number}}', {
                  number: index + 1
                })}
              </legend>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <div className="grid gap-1">
                  <Label htmlFor={`${field}-path`}>
                    {t('bots.teams.webhookField', 'Payload field')}
                  </Label>
                  <Input
                    id={`${field}-path`}
                    maxLength={WEBHOOK_FILTER_LIMITS.maxPathLength}
                    placeholder={t('bots.teams.webhookFieldExample', 'For example, {{path}}', {
                      path: 'body.severity'
                    })}
                    value={clause.path}
                    onChange={(change) => changeClause({ ...clause, path: change.target.value })}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`${field}-operator`}>
                    {t('bots.teams.webhookOperator', 'Operator')}
                  </Label>
                  <Select
                    value={clause.op}
                    onValueChange={(selection) => {
                      const op = WEBHOOK_WHERE_OPS.find((value) => value === selection)
                      if (op) {
                        const nextValues =
                          op === 'exists' || op === '!exists'
                            ? []
                            : op === 'in' && values.length
                              ? values
                              : [values[0] ?? valueInput()]
                        changeClause({ ...clause, op, values: nextValues })
                      }
                    }}
                  >
                    <SelectTrigger id={`${field}-operator`} className="min-w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEBHOOK_WHERE_OPS.map((op) => (
                        <SelectItem key={op} value={op}>
                          {op}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {values.map((value, valueIndex) => {
                const valueId = value.id
                return (
                  <div key={valueId} className="grid gap-1">
                    <Label htmlFor={valueId}>
                      {t('bots.teams.webhookValue', 'Value {{number}}', { number: valueIndex + 1 })}
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id={valueId}
                        maxLength={WEBHOOK_FILTER_LIMITS.maxValueLength}
                        value={value.text}
                        onChange={(change) =>
                          changeClause({
                            ...clause,
                            values: values.map((entry) =>
                              entry.id === valueId ? { ...entry, text: change.target.value } : entry
                            )
                          })
                        }
                      />
                      {values.length > 1 ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            changeClause({
                              ...clause,
                              values: values.filter((entry) => entry.id !== valueId)
                            })
                          }
                        >
                          {t('bots.teams.webhookRemoveValue', 'Remove value')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )
              })}
              <div className="flex flex-wrap gap-2">
                {clause.op === 'in' && values.length < WEBHOOK_FILTER_LIMITS.maxValues ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      changeClause({
                        ...clause,
                        values: [...values, valueInput()]
                      })
                    }
                  >
                    {t('bots.teams.webhookAddValue', 'Add value')}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => changeWhere(where.filter((entry) => entry.id !== field))}
                >
                  {t('bots.teams.webhookRemoveCondition', 'Remove condition')}
                </Button>
              </div>
            </fieldset>
          )
        })}
        <Button
          size="sm"
          variant="outline"
          className="justify-self-start"
          disabled={where.length >= WEBHOOK_FILTER_LIMITS.maxWhere}
          onClick={() =>
            changeWhere([...where, conditionInput({ path: '', op: '=', values: [''] })])
          }
        >
          {t('bots.teams.webhookAddCondition', 'Add condition')}
        </Button>
        <div className="grid gap-1">
          <Label htmlFor={`${id}-subject-field`}>
            {t('bots.teams.webhookSubjectField', 'Subject field')}
          </Label>
          <Input
            id={`${id}-subject-field`}
            maxLength={WEBHOOK_FILTER_LIMITS.maxPathLength}
            value={event.subjectFrom ?? ''}
            onChange={(change) =>
              onChange({ ...event, subjectFrom: change.target.value || undefined })
            }
          />
          <Label htmlFor={`${id}-subject-value`}>
            {t('bots.teams.webhookSubjectValue', 'Subject must equal')}
          </Label>
          <Input
            id={`${id}-subject-value`}
            maxLength={WEBHOOK_FILTER_LIMITS.maxValueLength}
            value={event.subject ?? ''}
            onChange={(change) => onChange({ ...event, subject: change.target.value || undefined })}
          />
        </div>
      </div>
    </details>
  )
}
