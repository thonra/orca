import { DraftConversationPanel } from '@/components/creation/DraftConversationPanel'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type {
  BotSmartDraftRequest,
  BotSmartProposal
} from '../../../../shared/bots/bot-smart-draft'
import type { useNewBotSmart } from './use-new-bot-smart'
import { BotAgentLaunchPicker } from './BotAgentLaunchPicker'
import type { BotAgentMenu } from './use-bot-agent-choices'
import type { useBotAgentSetup } from './use-bot-agent-setup'

export function NewBotSmartPanel({
  smart,
  currentDraft,
  onApply,
  onHide,
  onDiscard,
  agentSetup,
  menu
}: {
  smart: ReturnType<typeof useNewBotSmart>
  currentDraft: BotSmartDraftRequest['currentDraft']
  onApply: (draft: BotSmartProposal) => void
  onHide: () => void
  onDiscard: () => void
  agentSetup: ReturnType<typeof useBotAgentSetup>
  menu: BotAgentMenu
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
      footer={
        menu.choices.length ? (
          <div className="space-y-1 border-t border-border pt-3">
            <Label>{t('bots.new.smart.botAgent', 'Bot agent')}</Label>
            <BotAgentLaunchPicker
              model={menu.model}
              choices={menu.choices}
              value={agentSetup.setup}
              onChange={agentSetup.setSetup}
              keptPermission={agentSetup.intent}
              chatDefault={agentSetup.chatDefault}
              showChatDefaultHint={false}
            />
          </div>
        ) : null
      }
    />
  )
}
