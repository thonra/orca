import { DraftConversationPanel } from '@/components/creation/DraftConversationPanel'
import { useTranslate } from '@/i18n/use-translate'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import type {
  BotSmartCurrentTeam,
  BotSmartTeamDraft
} from '../../../../../shared/bots/bot-smart-team-draft'
import type { useBotTeamSmartDraft } from './use-bot-team-smart-draft'

export function BotTeamSmartPanel({
  smart,
  currentTeam,
  onApply
}: {
  smart: ReturnType<typeof useBotTeamSmartDraft>
  currentTeam: BotSmartCurrentTeam | undefined
  onApply: (draft: BotSmartTeamDraft) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DraftConversationPanel
      smart={smart}
      targetHost={LOCAL_EXECUTION_HOST_ID}
      allowWorkspace={false}
      onHide={() => smart.changeOpen(false)}
      onDiscard={smart.reset}
      discardLabel={t('bots.teams.resetSmart', 'Clear conversation')}
      placeholder={t('bots.teams.smartGoal', 'Describe your goal')}
      failureMessage={t(
        'bots.teams.smartReplyFailed',
        'Couldn’t draft a reply. Try again or edit the team manually.'
      )}
      sendDraft={(agent, model) => {
        void smart.generate(
          agent,
          model,
          {
            mode: 'team',
            currentDraft: { name: '', purpose: '' },
            currentTeam
          },
          onApply
        )
      }}
    />
  )
}
