// @protected-copy scope=file
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { useId } from 'react'
import type { BotTeamSkillLinkReview } from '../../../../../shared/bots/bot-team-assets'

export function BotTeamReviewedSkillLink({
  link,
  checked,
  onChange
}: {
  link: BotTeamSkillLinkReview
  checked: boolean
  onChange: (id: string, approved: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <li className="grid gap-1 break-words">
      <span>
        {t('bots.teams.assetsReviewLink', 'Link Skill · {{name}} · {{source}}', {
          name: link.name,
          source: link.source
        })}
      </span>
      {link.outside ? (
        <div className="flex items-start gap-2">
          <Checkbox
            id={id}
            checked={checked}
            onCheckedChange={(value) => onChange(link.id, value === true)}
          />
          <Label htmlFor={id} variant="dialog-muted">
            {t('bots.teams.assetsApproveOutsideLink', 'Keep this source outside {{project}}', {
              project: link.outside
            })}
          </Label>
        </div>
      ) : null}
    </li>
  )
}
