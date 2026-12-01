import { useTranslate } from '@/i18n/use-translate'
import { botProjectGroupKey } from '../../../../../shared/bots/bot-project-groups'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import type { BotTeamRecovery } from './bot-team-recovery'

export function BotTeamRecoveryNotice({
  recovery,
  options,
  hostLabel
}: {
  recovery: BotTeamRecovery
  options: readonly BotProjectGroupOption[]
  hostLabel: string
}): React.JSX.Element {
  const t = useTranslate()
  const key = botProjectGroupKey({ hostId: recovery.hostId, id: recovery.projectGroupId })
  const original = options.find((option) => option.key === key)
  const saved = recovery.destination
  return (
    <p className="text-sm">
      {t(
        'bots.teams.resumeDescription',
        'Resume the deployment you confirmed for {{project}} on {{computer}}.',
        {
          project: saved?.project ?? original?.label ?? recovery.projectGroupId,
          computer: saved?.detail ?? saved?.computer ?? original?.detail ?? hostLabel
        }
      )}
    </p>
  )
}
