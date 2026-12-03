import { useId, type ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { BOT_ITEMS_STALE_CHOICES, type BotAgent } from '../../../../../shared/bot-types'
import {
  BOT_TEAM_PROJECT_INTENTS,
  type BotTeamPreferences,
  type BotTeamProjectIntent
} from '../../../../../shared/bots/bot-team-library'
import {
  LOOK_AROUND_DEFAULTS,
  LOOK_AROUND_EVERY_CHOICES,
  LOOK_AROUND_FOCUS_MAX_LENGTH,
  lookAroundSupported
} from '../../../../../shared/bots/bot-look-around'
import { lookAroundEveryLabel } from '../../../../../shared/bots/bot-look-around-every-label'
import { TIDY_UP_EVERY_CHOICES } from '../../../../../shared/bots/bot-tidy-up'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'

export type BotTeamMemberTargets = {
  home?: string
  sidebar?: string
  installBundledSkills?: boolean
}
const defaultPreferences = {}
const defaultTargets = {}

function PreferenceSwitch({
  label,
  checked,
  disabled,
  onChange
}: {
  label: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id}>{label}</Label>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}

export function BotTeamMemberPreferences({
  agent,
  replyOnly,
  preferences = defaultPreferences,
  destinations,
  targets = defaultTargets,
  onTargets,
  onChange
}: {
  agent?: BotAgent
  replyOnly: boolean
  preferences?: BotTeamPreferences
  destinations?: readonly BotProjectGroupOption[]
  targets?: BotTeamMemberTargets
  onTargets: (targets: BotTeamMemberTargets) => void
  onChange: (preferences: BotTeamPreferences) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const set = (next: Partial<BotTeamPreferences>): void => onChange({ ...preferences, ...next })
  const notify = preferences.notifications ?? {
    needsPermission: true,
    taskComplete: true,
    couldNotFinish: true
  }
  const look = preferences.lookAround ?? { ...LOOK_AROUND_DEFAULTS, on: false }
  const tidy = preferences.tidyUp ?? { on: false, every: 'night' }
  const placementLabels: Record<BotTeamProjectIntent, string> = {
    target: t('bots.teams.followTarget', 'Follow deployment target'),
    choose: t('bots.teams.chooseAtDeployment', 'Choose at deployment'),
    none: t('bots.teams.unassigned', 'Unassigned')
  }
  return (
    <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm">
        {t('bots.teams.advanced', 'Advanced settings')}
      </summary>
      <div className="mt-3 grid gap-4">
        <PreferenceSwitch
          label={t('bots.teams.routeWorkers', 'Route workers by task workspace')}
          checked={preferences.routeWorkersByTaskWorkspace === true}
          onChange={(routeWorkersByTaskWorkspace) => set({ routeWorkersByTaskWorkspace })}
        />
        <div className="grid gap-1">
          <Label htmlFor={`${id}-stale`}>
            {t('bots.settingsView.itemsStale.title', 'Mark items stale after')}
          </Label>
          <Select
            value={
              preferences.itemsStale === undefined ? 'default' : String(preferences.itemsStale)
            }
            onValueChange={(value) =>
              set({
                itemsStale: BOT_ITEMS_STALE_CHOICES.find((choice) => String(choice) === value)
              })
            }
          >
            <SelectTrigger id={`${id}-stale`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">{t('bots.teams.useDefault', 'Use default')}</SelectItem>
              {BOT_ITEMS_STALE_CHOICES.map((choice) => (
                <SelectItem key={choice} value={String(choice)}>
                  {choice === 'never'
                    ? t('bots.settingsView.itemsStale.never', 'Never')
                    : t('bots.settingsView.itemsStale.days', '{{days}} days', { days: choice })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {(
          [
            ['home', t('bots.teams.homeProjectGroup', 'Home Chat Project Group')],
            ['sidebar', t('bots.teams.sidebarProjectGroup', 'Sidebar Project Group')]
          ] as const
        ).map(([field, label]) => (
          <div key={field} className="grid gap-1">
            <Label htmlFor={`${id}-${field}`}>{label}</Label>
            <Select
              value={preferences[field] ?? (field === 'sidebar' ? 'target' : 'none')}
              onValueChange={(value) => {
                const intent = BOT_TEAM_PROJECT_INTENTS.find((entry) => entry === value)
                set({ [field]: intent })
              }}
            >
              <SelectTrigger id={`${id}-${field}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BOT_TEAM_PROJECT_INTENTS.map((entry) => (
                  <SelectItem key={entry} value={entry}>
                    {placementLabels[entry]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {destinations && preferences[field] === 'choose' ? (
              <Select
                value={targets[field] ?? ''}
                onValueChange={(value) => onTargets({ ...targets, [field]: value })}
              >
                <SelectTrigger aria-label={label}>
                  <SelectValue
                    placeholder={t('bots.teams.chooseProject', 'Choose a project group')}
                  />
                </SelectTrigger>
                <SelectContent>
                  {destinations.map(({ value, label, detail, key }) => (
                    <SelectItem key={key} value={value.id}>
                      {label}
                      {detail ? ` · ${detail}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
        ))}
        <fieldset className="grid gap-2 border-t pt-2">
          <legend className="text-sm font-medium">
            {t('bots.teams.notifications', 'Notifications')}
          </legend>
          {(
            [
              ['needsPermission', t('bots.teams.needsPermission', 'Permission requests')],
              ['taskComplete', t('bots.teams.taskComplete', 'Task completed')],
              ['couldNotFinish', t('bots.teams.couldNotFinish', 'Task failed')]
            ] as const
          ).map(([field, label]) => (
            <PreferenceSwitch
              key={field}
              label={label}
              checked={notify[field]}
              onChange={(checked) => set({ notifications: { ...notify, [field]: checked } })}
            />
          ))}
        </fieldset>
        <fieldset className="grid gap-2 border-t pt-2">
          <legend className="text-sm font-medium">
            {t('settings.bots.lookAround.title', 'Look around')}
          </legend>
          <PreferenceSwitch
            label={t('bots.teams.enableLookAround', 'Enable Look around on deployment')}
            checked={look.on}
            disabled={replyOnly && !look.on}
            onChange={(on) =>
              set({
                lookAround: {
                  on,
                  every: look.every,
                  weekdaysOnly: look.weekdaysOnly,
                  focus: look.focus
                }
              })
            }
          />
          {agent && !lookAroundSupported(agent) ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'bots.teams.lookAroundUnsupported',
                'This agent does not support Look around. Turn it off or choose another agent before deploying.'
              )}
            </p>
          ) : null}
          <Select
            value={look.every}
            onValueChange={(value) => {
              const every = LOOK_AROUND_EVERY_CHOICES.find((choice) => choice === value)
              if (every) {
                set({ lookAround: { ...look, every } })
              }
            }}
          >
            <SelectTrigger
              aria-label={t('bots.teams.lookAroundFrequency', 'Look around frequency')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LOOK_AROUND_EVERY_CHOICES.map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {lookAroundEveryLabel(choice, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <PreferenceSwitch
            label={t('bots.teams.weekdaysOnly', 'Weekdays only')}
            checked={look.weekdaysOnly}
            onChange={(weekdaysOnly) => set({ lookAround: { ...look, weekdaysOnly } })}
          />
          <Label htmlFor={`${id}-focus`}>
            {t('bots.teams.lookAroundFocus', 'What to look for')}
          </Label>
          <Textarea
            id={`${id}-focus`}
            value={look.focus}
            maxLength={LOOK_AROUND_FOCUS_MAX_LENGTH}
            onChange={(event) => set({ lookAround: { ...look, focus: event.target.value } })}
          />
        </fieldset>
        <fieldset className="grid gap-2 border-t pt-2">
          <legend className="text-sm font-medium">
            {t('bots.teams.memoryUpkeep', 'Memory upkeep')}
          </legend>
          <PreferenceSwitch
            label={t('bots.teams.enableMemoryUpkeep', 'Enable Memory upkeep on deployment')}
            checked={tidy.on}
            disabled={replyOnly && !tidy.on}
            onChange={(on) => set({ tidyUp: { ...tidy, on } })}
          />
          <Select
            value={tidy.every}
            onValueChange={(value) => {
              const every = TIDY_UP_EVERY_CHOICES.find((choice) => choice === value)
              if (every) {
                set({ tidyUp: { ...tidy, every } })
              }
            }}
          >
            <SelectTrigger aria-label={t('bots.teams.memoryFrequency', 'Memory upkeep frequency')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIDY_UP_EVERY_CHOICES.map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {choice === 'night'
                    ? t('bots.teams.memoryNightly', 'Nightly')
                    : t('bots.teams.memoryWeekly', 'Weekly')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </fieldset>
      </div>
    </details>
  )
}
