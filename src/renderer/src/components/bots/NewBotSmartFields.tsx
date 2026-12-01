import { useId } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { useTranslate } from '@/i18n/use-translate'
import {
  BOT_TEMPLATES,
  type BotTemplate,
  type BotTemplateSkill
} from '../../../../shared/bots/bot-templates'
import { botTemplateWord } from '../../../../shared/bots/bot-template-text'
import { BOT_SOUL_DRAFT_LIMIT } from '../../../../shared/bots/bot-smart-draft'

import { NewBotTemplateParts } from './NewBotTemplateParts'
import type { SmartAutomationSuggestion } from './use-new-bot-smart-creation'

const NO_PACKAGE = 'no-package'

export function NewBotSmartFields({
  suggestions,
  onSuggestionChange,
  template,
  onTemplateChange,
  packages,
  hostLabel,
  kept,
  onKeptChange,
  soul,
  soulEdited,
  onSoulChange
}: {
  suggestions: readonly SmartAutomationSuggestion[]
  onSuggestionChange: (id: string, text: string) => void
  template: BotTemplate | undefined
  onTemplateChange: (id: string | undefined) => void
  packages: boolean
  hostLabel: string
  kept: ReadonlySet<BotTemplateSkill>
  onKeptChange: (skill: BotTemplateSkill, on: boolean) => void
  soul: string
  soulEdited: boolean
  onSoulChange: (soul: string | undefined) => void
}) {
  const t = useTranslate()
  const templateId = useId()
  const soulId = useId()
  const suggestionsId = useId()
  return (
    <div className="space-y-4">
      <details className="space-y-1">
        <summary className="cursor-pointer text-sm font-medium">
          {t('bots.new.smart.soul', 'Initial SOUL.md')}
        </summary>
        <ImeTextarea
          id={soulId}
          aria-label={t('bots.new.smart.soul', 'Initial SOUL.md')}
          rows={6}
          maxLength={BOT_SOUL_DRAFT_LIMIT}
          value={soul}
          onChange={(event) => onSoulChange(event.target.value)}
          className="w-full resize-y rounded-md border border-input bg-transparent px-2 py-1.5 font-mono text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        {soulEdited ? (
          <Button variant="ghost" size="sm" type="button" onClick={() => onSoulChange(undefined)}>
            {t('bots.new.smart.resetSoul', 'Use proposal text')}
          </Button>
        ) : null}
      </details>
      {suggestions.length ? (
        <div className="space-y-1" role="group" aria-labelledby={suggestionsId}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <p id={suggestionsId} className="text-xs font-medium">
              {t('bots.new.smart.suggestions', 'Automation suggestions')}
            </p>
            <span className="text-xs text-muted-foreground">
              {t('bots.new.smart.suggestionsInSoul', 'Saved in SOUL.md')}
            </span>
          </div>
          {suggestions.map((suggestion, index) => (
            <ImeTextarea
              key={suggestion.id}
              aria-label={t('bots.new.smart.suggestion', 'Suggestion {{number}}', {
                number: index + 1
              })}
              rows={2}
              maxLength={200}
              value={suggestion.text}
              onChange={(event) => onSuggestionChange(suggestion.id, event.target.value)}
              className="w-full resize-y rounded-md border border-input bg-transparent px-2 py-1.5 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          ))}
        </div>
      ) : null}
      <div className="space-y-1">
        <Label htmlFor={templateId}>
          {t('bots.new.smart.templatePackage', 'Template package')}
        </Label>
        <Select
          value={template?.id ?? NO_PACKAGE}
          onValueChange={(id) => onTemplateChange(id === NO_PACKAGE ? undefined : id)}
          disabled={!packages && !template}
        >
          <SelectTrigger id={templateId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_PACKAGE}>{t('bots.new.smart.noPackage', 'None')}</SelectItem>
            {BOT_TEMPLATES.map((entry) => (
              <SelectItem key={entry.id} value={entry.id} disabled={!packages}>
                {botTemplateWord(entry, 'name', t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {template ? (
          <NewBotTemplateParts
            template={template}
            packages={packages}
            hostLabel={hostLabel}
            kept={kept}
            onKeptChange={onKeptChange}
            showScheduleDestination
          />
        ) : null}
        {!packages && !template ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.new.smart.noTemplateSupport',
              'Skills and schedules require a newer Orca on this computer.'
            )}
          </p>
        ) : null}
      </div>
    </div>
  )
}
