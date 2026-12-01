import type {
  BotSmartDraftRequest,
  BotSmartProposal
} from '../../../../shared/bots/bot-smart-draft'
import { useCreationDraft } from '@/components/creation/use-creation-draft'

export function useNewBotSmart() {
  return useCreationDraft<Pick<BotSmartDraftRequest, 'currentDraft'>, BotSmartProposal>(
    window.api.botDraft
  )
}
