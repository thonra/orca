import { useId } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { SmartSkillPoolSettings } from '@/components/settings/smart-suggestions/SmartSkillPoolSettings'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { smartSkillKey } from '../../../../shared/bots/bot-smart-skills'
import type { useSmartBotSkills } from './use-smart-bot-skills'

export function BotSmartSkillReview({
  items,
  status,
  hostId,
  change
}: ReturnType<typeof useSmartBotSkills>['review']) {
  const t = useTranslate()
  const id = useId()
  const messages = {
    'empty-pool': t(
      'bots.new.smart.skillPoolEmpty',
      'Add skills to the pool, then send a Smart message.'
    ),
    ineligible: t(
      'bots.new.smart.skillPoolIneligible',
      'No pool skills match this computer and agent.'
    ),
    unavailable: t(
      'bots.new.smart.skillCatalogUnavailable',
      'Skill suggestions are unavailable on this computer.'
    ),
    refresh: t(
      'bots.new.smart.skillPoolRefresh',
      'Send a Smart message to check skills for this bot.'
    ),
    ready: items.length
      ? null
      : t('bots.new.smart.skillNoneRecommended', 'Smart found no skills to suggest for this draft.')
  }
  const message = messages[status]
  const poolLabel = t('settings.smartSuggestions.skills', 'Bot skill pool')
  return (
    <div role="group" aria-labelledby={id} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <p id={id} className="text-xs font-medium">
          {t('bots.new.smart.suggestedSkills', 'Suggested skills')}
        </p>
        {message && (
          <Dialog>
            <DialogTrigger asChild>
              <Button type="button" variant="link" size="inlineText">
                {poolLabel}
              </Button>
            </DialogTrigger>
            <DialogContent size="form" showCloseButton scrollable>
              <DialogHeader>
                <DialogTitle>{poolLabel}</DialogTitle>
                <DialogDescription>
                  {t(
                    'bots.new.smart.skillPoolSettings',
                    'Settings → Smart Suggestions → Bot skill pool'
                  )}
                </DialogDescription>
              </DialogHeader>
              <SmartSkillPoolSettings initialHostId={hostId} showHeading={false} />
            </DialogContent>
          </Dialog>
        )}
      </div>
      {message && (
        <p role="status" className="text-xs text-muted-foreground">
          {message}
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
