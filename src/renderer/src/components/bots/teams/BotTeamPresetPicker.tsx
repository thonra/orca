import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  BOT_TEAM_PRESET_IDS,
  BOT_TEAM_PRESETS,
  type BotTeamPresetId
} from '../../../../../shared/bots/bot-team-presets'
import { DRAFT_SOURCE_LIMIT } from '../../../../../shared/text-generation/draft-generation'
import {
  botTeamBuiltInPermissions,
  type BotTeamPresetConfig,
  type SavedBotTeamPreset
} from '../../../../../shared/bots/bot-team-library'

type PresetSelection = { id: string; revision: string | null; config: BotTeamPresetConfig }

export function BotTeamPresetPicker({
  busy,
  smartAvailable,
  library,
  onNew,
  onPick,
  onRestore,
  onSuggest
}: {
  busy: boolean
  smartAvailable: boolean
  library: readonly SavedBotTeamPreset[]
  onNew: () => void
  onPick: (preset: PresetSelection, mode: 'edit' | 'deploy') => void
  onRestore: (preset: SavedBotTeamPreset) => void
  onSuggest: (goal: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [goal, setGoal] = useState('')
  const presets: Record<BotTeamPresetId, { name: string; description: string }> = {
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
        'Triage supplied observations and plan a response with a separate operator.'
      )
    }
  }
  const builtIn = BOT_TEAM_PRESET_IDS.map((id) => {
    const override = library.find((preset) => preset.id === id)
    return {
      selection: override ?? {
        id,
        revision: null,
        config: {
          name: presets[id].name,
          members: BOT_TEAM_PRESETS[id].roles.map(({ id, name, purpose, soul, tools }) => ({
            id,
            name,
            purpose,
            soul,
            ...botTeamBuiltInPermissions(tools)
          }))
        }
      },
      description: presets[id].description,
      override
    }
  })
  const personal = library.filter(({ id }) => !builtIn.some(({ selection }) => selection.id === id))
  const row = (
    selection: PresetSelection,
    description?: string,
    override?: SavedBotTeamPreset
  ): React.JSX.Element => (
    <li
      key={selection.id}
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-medium break-words">{selection.config.name}</h4>
          {override ? (
            <span className="rounded-full bg-muted px-2 text-xs text-muted-foreground">
              {t('bots.teams.customized', 'Customized')}
            </span>
          ) : null}
        </div>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-label={selection.config.name}>
        {override ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onRestore(override)}>
            {t('bots.teams.restorePreset', 'Restore built-in')}
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onPick(selection, 'edit')}>
          {t('bots.teams.editPreset', 'Edit')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => onPick(selection, 'deploy')}
        >
          {t('bots.teams.deploy', 'Deploy')}
        </Button>
      </div>
    </li>
  )
  return (
    <div className="grid gap-4">
      <section className="grid gap-2">
        <h3 className="text-sm font-medium">
          {t('bots.teams.builtInPresets', 'Built-in presets')}
        </h3>
        <ul className="grid gap-2">
          {builtIn.map(({ selection, description, override }) =>
            row(selection, description, override)
          )}
        </ul>
      </section>
      <section className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">{t('bots.teams.myPresets', 'My presets')}</h3>
          <Button variant="outline" size="sm" disabled={busy} onClick={onNew}>
            {t('bots.teams.newPreset', 'New preset')}
          </Button>
        </div>
        {personal.length ? (
          <ul className="grid gap-2">{personal.map((selection) => row(selection))}</ul>
        ) : null}
      </section>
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
