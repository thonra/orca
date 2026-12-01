import { DraftConversationPanel } from '@/components/creation/DraftConversationPanel'
import { useTranslate } from '@/i18n/use-translate'
import type {
  BotSmartDraftRequest,
  BotSmartProposal
} from '../../../../shared/bots/bot-smart-draft'
import type { useNewBotSmart } from './use-new-bot-smart'

export function NewBotSmartPanel({
  smart,
  currentDraft,
  onApply,
  onHide,
  onDiscard
}: {
  smart: ReturnType<typeof useNewBotSmart>
  currentDraft: BotSmartDraftRequest['currentDraft']
  onApply: (draft: BotSmartProposal) => void
  onHide: () => void
  onDiscard: () => void
}) {
  const t = useTranslate()
  return (
    <DraftConversationPanel
      smart={smart}
      onHide={onHide}
      onDiscard={onDiscard}
      placeholder={t('bots.new.smart.goal', 'What should this bot do?')}
      failureMessage={t(
        'bots.new.smart.failed',
        'Couldn’t draft a reply. Try again or edit the bot manually.'
      )}
      sendDraft={(agent, model) => void smart.generate(agent, model, { currentDraft }, onApply)}
    />
  )
}
