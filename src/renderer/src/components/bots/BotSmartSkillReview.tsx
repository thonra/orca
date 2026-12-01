import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { smartSkillKey } from '../../../../shared/bots/bot-smart-skills'
import type { useSmartBotSkills } from './use-smart-bot-skills'

export function BotSmartSkillReview({
  items,
  unavailable,
  change
}: ReturnType<typeof useSmartBotSkills>['review']) {
  const t = useTranslate()
  const id = useId()
  if (!items.length && !unavailable) {
    return null
  }
  return (
    <div role="group" aria-labelledby={id} className="space-y-2">
      <p id={id} className="text-xs font-medium">
        {t('bots.new.smart.suggestedSkills', 'Suggested skills')}
      </p>
      {unavailable && (
        <p role="status" className="text-xs text-muted-foreground">
          {t(
            'bots.new.smart.skillCatalogUnavailable',
            'Skill suggestions are unavailable on this computer.'
          )}
        </p>
      )}
      {items.map(({ entry, checked, available, duplicate, limit }, index) => {
        const fieldId = `${id}-${index}`
        return (
          <div key={smartSkillKey(entry.ref)} className="flex items-start gap-2">
            <Checkbox
              id={fieldId}
              checked={checked}
              disabled={!available || (!checked && (duplicate || limit))}
              onCheckedChange={(next) => change(entry, next === true)}
            />
            <div className="min-w-0">
              <Label htmlFor={fieldId}>{entry.name}</Label>
              <p className="text-xs text-muted-foreground">
                {entry.sourceLabel}
                {!available && ` · ${t('settings.smartSuggestions.skillStale', 'Unavailable')}`}
                {available &&
                  duplicate &&
                  ` · ${t('bots.new.smart.skillDuplicate', 'Same name as a selected skill')}`}
              </p>
            </div>
          </div>
        )
      })}
    </div>
  )
}
