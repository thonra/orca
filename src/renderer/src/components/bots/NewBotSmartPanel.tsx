import type { SmartBotSkillCandidate } from './use-smart-bot-skills'
import { DraftConversationPanel } from '@/components/creation/DraftConversationPanel'
import { useTranslate } from '@/i18n/use-translate'
import type {
  BotSmartDraftRequest,
  BotSmartProposal
} from '../../../../shared/bots/bot-smart-draft'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { useNewBotSmart } from './use-new-bot-smart'

export function NewBotSmartPanel({
  smart,
  hostId,
  currentDraft,
  prepareSkills,
  onApply,
  onHide,
  onDiscard
}: {
  smart: ReturnType<typeof useNewBotSmart>
  hostId: ExecutionHostId
  currentDraft: BotSmartDraftRequest['currentDraft']
  prepareSkills: () => Promise<SmartBotSkillCandidate[]>
  onApply: (draft: BotSmartProposal, candidates: SmartBotSkillCandidate[]) => void
  onHide: () => void
  onDiscard: () => void
}) {
  const t = useTranslate()
  return (
    <DraftConversationPanel
      smart={smart}
      targetHost={hostId}
      onHide={onHide}
      onDiscard={onDiscard}
      placeholder={t('bots.new.smart.goal', 'What should this bot do?')}
      failureMessage={t(
        'bots.new.smart.failed',
        'Couldn’t draft a reply. Try again or edit the bot manually.'
      )}
      sendDraft={(agent, model, workspace) => {
        let candidates: SmartBotSkillCandidate[] = []
        void smart.generate(
          agent,
          model,
          async () => {
            candidates = await prepareSkills()
            return {
              currentDraft,
              eligibleSkills: candidates.map(({ id, name, description, ref }) => ({
                id,
                name,
                description,
                ref
              }))
            }
          },
          (draft) => onApply(draft, candidates),
          workspace
        )
      }}
    />
  )
}
