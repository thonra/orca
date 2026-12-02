// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import type { BotTeamRecoveryProgress } from '../../../../../shared/bots/bot-team-deployment-recovery'

export function BotTeamRecoveryMembers({
  progress
}: {
  progress: BotTeamRecoveryProgress
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <section className="grid gap-2 rounded-md border p-3">
      <h3 className="break-words text-sm font-medium">{progress.name}</h3>
      <ul aria-label={t('bots.teams.recoveryMembers', 'Deployment members')} className="grid gap-1">
        {progress.members.map(({ name, state }, index) => (
          <li
            key={`${name}:${index}`}
            className="flex flex-wrap items-baseline justify-between gap-x-3"
          >
            <span className="min-w-0 break-words text-sm">{name}</span>
            <span className="text-xs text-muted-foreground">
              {state === 'saved'
                ? t('bots.teams.recoveryMemberSaved', 'Saved · will be kept')
                : t('bots.teams.recoveryMemberPending', 'Still to create')}
            </span>
          </li>
        ))}
      </ul>
      {progress.requiresAutomationConditionSetup ? (
        <p className="text-sm text-muted-foreground">
          {t(
            'bots.teams.webhookConditionsOmitted',
            'Re-enter the omitted webhook conditions when setting up this automation.'
          )}
        </p>
      ) : null}
      {progress.groupSaved ? (
        <p className="text-xs text-muted-foreground">
          {t('bots.teams.recoverySavedGroup', 'The Bot Group is already saved and will be kept.')}
        </p>
      ) : null}
    </section>
  )
}
