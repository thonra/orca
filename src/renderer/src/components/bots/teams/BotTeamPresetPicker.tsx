import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  BOT_TEAM_PRESET_IDS,
  type BotTeamPresetId
} from '../../../../../shared/bots/bot-team-presets'
import { DRAFT_SOURCE_LIMIT } from '../../../../../shared/text-generation/draft-generation'

export function BotTeamPresetPicker({
  busy,
  smartAvailable,
  onPick,
  onSuggest
}: {
  busy: boolean
  smartAvailable: boolean
  onPick: (id: BotTeamPresetId, name: string) => void
  onSuggest: (goal: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [goal, setGoal] = useState('')
  const presets = {
    development: {
      name: t('bots.teams.presets.development.name', 'Development team'),
      description: t(
        'bots.teams.presets.development.description',
        'Turn a request into a plan, implement it, and get an independent review.'
      )
    },
    review: {
      name: t('bots.teams.presets.review.name', 'Independent review team'),
      description: t(
        'bots.teams.presets.review.description',
        'Review a change independently and check the evidence behind each finding.'
      )
    },
    investigation: {
      name: t('bots.teams.presets.investigation.name', 'Issue investigation team'),
      description: t(
        'bots.teams.presets.investigation.description',
        'Trace a problem and test competing explanations against the evidence.'
      )
    },
    monitoring: {
      name: t('bots.teams.presets.monitoring.name', 'Monitoring and operations team'),
      description: t(
        'bots.teams.presets.monitoring.description',
        'Triage supplied observations and keep any execution with a separate operator.'
      )
    }
  }
  return (
    <div className="grid gap-4">
      <ul className="grid gap-2 sm:grid-cols-2">
        {BOT_TEAM_PRESET_IDS.map((id) => {
          const preset = presets[id]
          return (
            <li key={id}>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={busy}
                onClick={() => onPick(id, preset.name)}
                className="h-full w-full justify-start text-left whitespace-normal"
              >
                <span className="grid gap-1 py-2">
                  <span>{preset.name}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {preset.description}
                  </span>
                </span>
              </Button>
            </li>
          )
        })}
      </ul>
      <div className="grid gap-2 border-t pt-4">
        <Label htmlFor="bot-team-goal">{t('bots.teams.smartGoal', 'Describe your goal')}</Label>
        <Textarea
          id="bot-team-goal"
          rows={3}
          maxLength={DRAFT_SOURCE_LIMIT}
          value={goal}
          disabled={busy || !smartAvailable}
          onChange={(event) => setGoal(event.target.value)}
        />
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !smartAvailable || !goal.trim()}
            onClick={() => onSuggest(goal.trim())}
          >
            {busy
              ? t('bots.teams.drafting', 'Drafting…')
              : t('bots.teams.suggest', 'Suggest with Smart')}
          </Button>
          {!smartAvailable ? (
            <p className="text-xs text-muted-foreground">
              {t('bots.teams.smartUnavailable', 'Smart needs a local Codex or Claude agent.')}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
