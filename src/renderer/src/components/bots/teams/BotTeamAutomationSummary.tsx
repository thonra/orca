// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import { automationEventKind } from '../../../../../shared/automation-event-triggers'
import {
  teamAutomationNeedsBinding,
  type BotTeamAutomationRule
} from '../../../../../shared/bots/bot-team-automation-rules'
import { tuiAgentDisplayName } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { eventLabel } from '../bot-automation-when'
import { WebhookOnlyWhen, hasWebhookFilters } from '../webhooks/webhook-filter-text'
import { BotTeamWebhookConditionNotice } from './BotTeamWebhookConditions'

export function BotTeamAutomationSummary({
  rule,
  memberName
}: {
  rule: BotTeamAutomationRule
  memberName?: string
}): React.JSX.Element {
  const t = useTranslate()
  const details = [
    ...(rule.schedule ? [rule.schedule] : []),
    ...(rule.events ?? []).flatMap(({ source, event, textContains, minutesBefore }) => {
      const kind = automationEventKind(source, event)
      return kind
        ? [
            eventLabel(kind),
            source !== 'webhook' &&
              textContains &&
              t('bots.teams.automationEventMatch', 'Matches “{{text}}”', { text: textContains }),
            minutesBefore !== undefined &&
              t('bots.teams.automationEventOffset', '{{minutes}} min before', {
                minutes: minutesBefore
              })
          ].filter(Boolean)
        : []
    })
  ]
  const results: Record<BotTeamAutomationRule['results'], string> = {
    chat: t('bots.teams.automationResultsChat', 'Bot Home'),
    none: t('bots.teams.automationResultsNone', 'Do not send results'),
    thread: t('bots.teams.automationResultsThread', 'Event thread'),
    'slack-channel': t('bots.teams.automationResultsSlack', 'Slack channel'),
    'linear-issue': t('bots.teams.automationResultsLinear', 'Linear issue')
  }
  return (
    <div className="min-w-0 break-words">
      <p className="text-sm font-medium">{rule.title}</p>
      <p className="text-xs text-muted-foreground">
        {[
          memberName,
          teamAutomationNeedsBinding(rule)
            ? t('bots.teams.automationNeedsBinding', 'Needs setup')
            : t('bots.teams.automationRemainsPaused', 'Starts paused')
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="text-xs text-muted-foreground">
        {[...details, rule.timezone].filter(Boolean).join(' · ')}
      </p>
      {(rule.events ?? [])
        .filter(({ source }) => source === 'webhook')
        .map((event) => (
          <div key={event.id} className="text-xs text-muted-foreground">
            {hasWebhookFilters(event) ? (
              <p>
                <WebhookOnlyWhen filters={event} />
              </p>
            ) : null}
            {event.subjectFrom ? (
              <p>
                {t('bots.teams.webhookSubjectFrom', 'Subject from {{path}}', {
                  path: event.subjectFrom
                })}
              </p>
            ) : null}
            {event.requiresConditionSetup ? <BotTeamWebhookConditionNotice /> : null}
          </div>
        ))}
      <p className="text-xs text-muted-foreground">
        {[
          rule.runsIn === 'new'
            ? t('bots.teams.automationNewConversation', 'New conversation')
            : t('bots.teams.automationRunsInHome', 'Runs in Bot Home'),
          t('bots.teams.automationReviewResults', 'Results to {{destination}}', {
            destination: results[rule.results]
          }),
          rule.wake
            ? t('bots.teams.automationWake', 'Wake the Bot when results arrive')
            : undefined,
          rule.agentSetup && tuiAgentDisplayName(rule.agentSetup.agent),
          rule.agentSetup?.launch?.model
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="text-xs whitespace-pre-wrap">{rule.prompt}</p>
    </div>
  )
}
