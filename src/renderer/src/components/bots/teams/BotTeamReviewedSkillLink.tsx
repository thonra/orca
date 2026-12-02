// @protected-copy scope=file
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { useId } from 'react'
import {
  skillLinkNeedsApproval,
  type BotTeamSkillLinkReview
} from '../../../../../shared/bots/bot-team-assets'

export function BotTeamReviewedSkillLink({
  link,
  memberName,
  checked,
  onChange
}: {
  link: Omit<BotTeamSkillLinkReview, 'roleId'>
  memberName?: string
  checked: boolean
  onChange: (id: string, approved: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <li className="grid gap-1 break-words">
      {memberName ? <span className="font-medium">{memberName}</span> : null}
      <span>
        {t('bots.teams.assetsReviewLink', 'Link Skill · {{name}} · {{source}}', {
          name: link.name,
          source: link.source
        })}
      </span>
      {skillLinkNeedsApproval(link) ? (
        <div className="flex items-start gap-2">
          <Checkbox
            id={id}
            checked={checked}
            onCheckedChange={(value) => onChange(link.id, value === true)}
          />
          <Label htmlFor={id} variant="dialog-muted">
            {link.changed
              ? link.outside
                ? t(
                    'bots.teams.assetsApproveUpdatedOutsideLink',
                    'Approve this updated Skill link from outside {{project}}',
                    { project: link.outside }
                  )
                : t('bots.teams.assetsApproveUpdatedLink', 'Approve this updated Skill link')
              : t('bots.teams.assetsApproveOutsideLink', 'Keep this source outside {{project}}', {
                  project: link.outside
                })}
          </Label>
        </div>
      ) : null}
    </li>
  )
}
