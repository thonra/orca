import { useMemo } from 'react'
import { useCreationDraft } from '@/components/creation/use-creation-draft'
import type {
  BotSmartDraftApi,
  BotSmartDraftRequest
} from '../../../../../shared/bots/bot-smart-draft'
import type { BotSmartTeamDraft } from '../../../../../shared/bots/bot-smart-team-draft'

function teamDraftTransport(api: BotSmartDraftApi | undefined) {
  return (
    api && {
      generate: async (request: BotSmartDraftRequest) => {
        const result = await api.generate(request)
        return result.status === 'ready' ? { ...result, draft: result.team ?? null } : result
      },
      cancel: api.cancel
    }
  )
}

export function useBotTeamSmartDraft() {
  const api = window.api.botDraft
  const transport = useMemo(() => teamDraftTransport(api), [api])
  return useCreationDraft<
    Required<Pick<BotSmartDraftRequest, 'mode'>> &
      Pick<BotSmartDraftRequest, 'currentDraft' | 'currentTeam'>,
    BotSmartTeamDraft
  >(transport)
}
