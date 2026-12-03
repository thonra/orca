// @protected-copy scope=file
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  BOT_TEAM_AUTOMATION_LIMIT,
  BOT_TEAM_AUTOMATION_RESULTS,
  BotTeamAutomationRuleSchema,
  type BotTeamAutomationRule
} from '../../../../../shared/bots/bot-team-automation-rules'
import type {
  BotTeamPresetConfig,
  BotTeamPresetMember
} from '../../../../../shared/bots/bot-team-library'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { newBotAgent } from '../../../../../shared/bots/bot-agent-choices'
import { BotAgentLaunchPicker } from '../BotAgentLaunchPicker'
import type { BotAgentMenu } from '../use-bot-agent-choices'
import { BotTeamAutomationEvents } from './BotTeamAutomationEvents'

const defaultSchedule = 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0'

function RuleFields({
  rule,
  members,
  menu,
  onChange
}: {
  rule: BotTeamAutomationRule
  members: readonly BotTeamPresetMember[]
  menu: BotAgentMenu
  onChange: (rule: BotTeamAutomationRule) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const member = members.find((entry) => entry.id === rule.roleId)
  const agent = member?.agent ?? newBotAgent(menu.choices, menu.defaultAgent)
  const edit = (next: Partial<BotTeamAutomationRule>): void => onChange({ ...rule, ...next })
  const resultLabels: Record<BotTeamAutomationRule['results'], string> = {
    chat: t('bots.teams.automationResultsChat', 'Bot Home'),
    none: t('bots.teams.automationResultsNone', 'Do not send results'),
    thread: t('bots.teams.automationResultsThread', 'Event thread'),
    'slack-channel': t('bots.teams.automationResultsSlack', 'Slack channel'),
    'linear-issue': t('bots.teams.automationResultsLinear', 'Linear issue')
  }
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor={`${id}-title`}>{t('bots.teams.automationTitle', 'Automation name')}</Label>
        <Input
          id={`${id}-title`}
          maxLength={200}
          value={rule.title}
          onChange={(event) => edit({ title: event.target.value })}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-member`}>
          {t('bots.teams.automationMember', 'Responsible Bot')}
        </Label>
        <Select value={rule.roleId} onValueChange={(roleId) => edit({ roleId })}>
          <SelectTrigger id={`${id}-member`}>
            <SelectValue placeholder={t('bots.teams.automationChooseMember', 'Choose a Bot')} />
          </SelectTrigger>
          <SelectContent>
            {members.map(({ id, name }) => (
              <SelectItem key={id} value={id}>
                {name || t('bots.teams.unnamedMember', 'New Bot')}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-prompt`}>
          {t('bots.teams.automationPrompt', 'Automation prompt')}
        </Label>
        <Textarea
          id={`${id}-prompt`}
          rows={3}
          maxLength={20000}
          value={rule.prompt}
          onChange={(event) => edit({ prompt: event.target.value })}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-schedule`}>
          {t('bots.teams.automationSchedule', 'Schedule (RRULE or cron)')}
        </Label>
        <Input
          id={`${id}-schedule`}
          maxLength={512}
          value={rule.schedule ?? ''}
          onChange={(event) => edit({ schedule: event.target.value || undefined })}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-zone`}>{t('bots.teams.automationTimezone', 'Time zone')}</Label>
        <Input
          id={`${id}-zone`}
          maxLength={64}
          value={rule.timezone ?? ''}
          placeholder={t('bots.teams.automationTargetTimezone', 'Follow deployment computer')}
          onChange={(event) => edit({ timezone: event.target.value || undefined })}
        />
      </div>
      <BotTeamAutomationEvents
        events={rule.events ?? []}
        onChange={(events) =>
          edit({
            events: events.length ? events : undefined,
            ...(events.length === 0 && rule.results === 'thread' ? { results: 'chat' } : {})
          })
        }
      />
      <div className="grid gap-1">
        <Label htmlFor={`${id}-conversation`}>
          {t('bots.teams.automationConversation', 'Run in')}
        </Label>
        <Select
          value={rule.runsIn}
          onValueChange={(value) =>
            edit({
              runsIn: value === 'chat' ? 'chat' : 'new',
              agentSetup: value === 'chat' ? undefined : rule.agentSetup
            })
          }
        >
          <SelectTrigger id={`${id}-conversation`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="new">
              {t('bots.teams.automationNewConversation', 'New conversation')}
            </SelectItem>
            <SelectItem value="chat">
              {t('bots.teams.automationResultsChat', 'Bot Home')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {rule.runsIn === 'new' && agent ? (
        <div className="grid gap-2">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-launch`}
              checked={Boolean(rule.agentSetup)}
              onCheckedChange={(value) =>
                edit({ agentSetup: value === true ? { agent } : undefined })
              }
            />
            <Label htmlFor={`${id}-launch`}>
              {t('bots.teams.automationOwnLaunch', 'Choose a separate Agent and model')}
            </Label>
          </div>
          {rule.agentSetup ? (
            <BotAgentLaunchPicker
              model={menu.model}
              choices={menu.choices}
              withPermission={false}
              value={rule.agentSetup}
              onChange={({ agent, launch }) => edit({ agentSetup: { agent, launch } })}
            />
          ) : null}
        </div>
      ) : null}
      <div className="grid gap-1">
        <Label htmlFor={`${id}-results`}>
          {t('bots.teams.automationResults', 'Send results to')}
        </Label>
        <Select
          value={rule.results}
          onValueChange={(value) => {
            const results = BOT_TEAM_AUTOMATION_RESULTS.find((item) => item === value)
            if (results) {
              edit({ results })
            }
          }}
        >
          <SelectTrigger id={`${id}-results`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BOT_TEAM_AUTOMATION_RESULTS.filter(
              (result) => result !== 'thread' || rule.events?.length
            ).map((result) => (
              <SelectItem key={result} value={result}>
                {resultLabels[result]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {rule.results === 'chat' ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-wake`}
            checked={rule.wake}
            onCheckedChange={(value) => edit({ wake: value === true })}
          />
          <Label htmlFor={`${id}-wake`}>
            {t('bots.teams.automationWake', 'Wake the Bot when results arrive')}
          </Label>
        </div>
      ) : null}
      {!member || !BotTeamAutomationRuleSchema.safeParse(rule).success ? (
        <p className="text-xs text-muted-foreground">
          {t(
            'bots.teams.automationIncomplete',
            'Choose a Bot, enter the name and prompt, and set a valid schedule or event.'
          )}
        </p>
      ) : null}
    </div>
  )
}

export function BotTeamAutomationRules({
  config,
  menu,
  onChange
}: {
  config: BotTeamPresetConfig
  menu: BotAgentMenu
  onChange: (config: BotTeamPresetConfig) => void
}): React.JSX.Element {
  const t = useTranslate()
  const rules = config.automations ?? []
  const members = config.members.filter((member) => member.tools !== 'reply-only')
  const firstMemberId = members[0]?.id
  const setRules = (next: BotTeamAutomationRule[]): void =>
    onChange({ ...config, automations: next.length ? next : undefined })
  return (
    <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm">
        {t('bots.teams.automationRules', 'Automation rules')}
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="text-xs text-muted-foreground">
          {t(
            'bots.teams.automationPaused',
            'New automations start paused. Event sources and external destinations need setup.'
          )}
        </p>
        {rules.map((rule) => (
          <details className="rounded-md border p-2" key={rule.id}>
            <summary className="mb-2 cursor-pointer text-sm font-medium">
              {rule.title || t('bots.teams.automationUntitled', 'Untitled automation')}
            </summary>
            <RuleFields
              rule={rule}
              members={members}
              menu={menu}
              onChange={(next) =>
                setRules(rules.map((entry) => (entry.id === next.id ? next : entry)))
              }
            />
            <Button
              className="mt-2 justify-self-start"
              variant="ghost"
              size="sm"
              onClick={() => setRules(rules.filter((entry) => entry.id !== rule.id))}
            >
              {t('bots.teams.automationRemove', 'Remove automation')}
            </Button>
          </details>
        ))}
        <Button
          className="justify-self-start"
          variant="outline"
          size="sm"
          disabled={!firstMemberId || rules.length >= BOT_TEAM_AUTOMATION_LIMIT}
          onClick={() => {
            if (!firstMemberId) {
              return
            }
            setRules([
              ...rules,
              {
                id: createNonSecureContextUuid(),
                roleId: firstMemberId,
                title: '',
                prompt: '',
                schedule: defaultSchedule,
                runsIn: 'new',
                results: 'chat',
                wake: false
              }
            ])
          }}
        >
          {t('bots.teams.automationAdd', 'Add automation')}
        </Button>
      </div>
    </details>
  )
}
