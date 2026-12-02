// @protected-copy scope=file
import { useId } from 'react'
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
  AUTOMATION_EVENT_KINDS,
  automationEventKind,
  MAX_AUTOMATION_EVENT_TRIGGERS
} from '../../../../../shared/automation-event-triggers'
import type { BotTeamAutomationRule } from '../../../../../shared/bots/bot-team-automation-rules'
import { MAX_MINUTES_BEFORE } from '../../../../../shared/automation-google-triggers'
import { eventLabel } from '../bot-automation-when'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { BotTeamWebhookConditions } from './BotTeamWebhookConditions'

type RuleEvents = NonNullable<BotTeamAutomationRule['events']>
const sources = ['slack', 'github', 'linear', 'webhook', 'gmail', 'calendar'] as const

export function BotTeamAutomationEvents({
  events,
  onChange
}: {
  events: RuleEvents
  onChange: (events: RuleEvents) => void
}): React.JSX.Element {
  const t = useTranslate()
  const base = useId()
  const updateEvent = (index: number, event: RuleEvents[number]): void =>
    onChange(events.map((value, current) => (current === index ? event : value)))
  return (
    <div className="grid gap-2">
      {events.map((entry, index) => {
        const id = `${base}-${entry.id}`
        return (
          <div key={id} className="grid gap-2 rounded-md border p-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="grid min-w-0 gap-1">
                <Label htmlFor={`${id}-source`}>
                  {t('bots.teams.automationEventSource', 'Event source')}
                </Label>
                <Select
                  value={entry.source}
                  onValueChange={(source) => {
                    const kind = sources.find((value) => value === source)
                    if (kind) {
                      updateEvent(index, {
                        id: entry.id,
                        source: kind,
                        event: AUTOMATION_EVENT_KINDS[kind][0]
                      })
                    }
                  }}
                >
                  <SelectTrigger id={`${id}-source`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="slack">
                      {t('bots.teams.automationSourceSlack', 'Slack')}
                    </SelectItem>
                    <SelectItem value="github">
                      {t('bots.teams.automationSourceGitHub', 'GitHub')}
                    </SelectItem>
                    <SelectItem value="linear">
                      {t('bots.teams.automationSourceLinear', 'Linear')}
                    </SelectItem>
                    <SelectItem value="webhook">
                      {t('bots.teams.automationWebhook', 'Webhook')}
                    </SelectItem>
                    <SelectItem value="gmail">
                      {t('bots.teams.automationSourceGmail', 'Gmail')}
                    </SelectItem>
                    <SelectItem value="calendar">
                      {t('bots.teams.automationSourceCalendar', 'Google Calendar')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid min-w-0 gap-1">
                <Label htmlFor={`${id}-event`}>{t('bots.teams.automationEvent', 'Event')}</Label>
                <Select
                  value={entry.event}
                  onValueChange={(event) => updateEvent(index, { ...entry, event })}
                >
                  <SelectTrigger id={`${id}-event`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUTOMATION_EVENT_KINDS[entry.source].map((event) => {
                      const kind = automationEventKind(entry.source, event)
                      return kind ? (
                        <SelectItem key={event} value={event}>
                          {eventLabel(kind)}
                        </SelectItem>
                      ) : null
                    })}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {entry.source !== 'calendar' ? (
              <div className="grid gap-1">
                <Label htmlFor={`${id}-match`}>
                  {entry.source === 'gmail'
                    ? t('bots.teams.automationSubjectContains', 'Email subject contains')
                    : t('bots.teams.automationTextContains', 'Event text contains')}
                </Label>
                <Input
                  id={`${id}-match`}
                  maxLength={200}
                  value={entry.textContains ?? ''}
                  onChange={(event) =>
                    updateEvent(index, { ...entry, textContains: event.target.value || undefined })
                  }
                />
              </div>
            ) : (
              <div className="grid gap-1">
                <Label htmlFor={`${id}-offset`}>
                  {t('bots.teams.automationMinutesBefore', 'Minutes before the event')}
                </Label>
                <Input
                  id={`${id}-offset`}
                  type="number"
                  min={0}
                  max={MAX_MINUTES_BEFORE}
                  value={entry.minutesBefore ?? ''}
                  onChange={(event) =>
                    updateEvent(index, {
                      ...entry,
                      minutesBefore: event.target.value ? Number(event.target.value) : undefined
                    })
                  }
                />
              </div>
            )}
            {entry.source === 'webhook' ? (
              <BotTeamWebhookConditions
                event={entry}
                onChange={(next) => updateEvent(index, next)}
              />
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              className="justify-self-start"
              onClick={() => onChange(events.filter((_event, current) => current !== index))}
            >
              {t('bots.teams.automationRemoveEvent', 'Remove event')}
            </Button>
          </div>
        )
      })}
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={events.length >= MAX_AUTOMATION_EVENT_TRIGGERS}
        onClick={() =>
          onChange([
            ...events,
            { id: createNonSecureContextUuid(), source: 'github', event: 'issue_opened' }
          ])
        }
      >
        {t('bots.teams.automationAddEvent', 'Add event')}
      </Button>
    </div>
  )
}
