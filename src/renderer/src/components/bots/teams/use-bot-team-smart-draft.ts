import { useEffect, useRef } from 'react'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { BotSmartDraftResult } from '../../../../../shared/bots/bot-smart-draft'
import { useSmartDraftAgent } from '../../creation/use-smart-draft-agent'

export function useBotTeamSmartDraft(): {
  available: boolean
  suggest: (source: string) => Promise<BotSmartDraftResult | null>
} {
  const active = useRef<string | null>(null)
  const { agent, ensureAgents } = useSmartDraftAgent()
  useEffect(() => {
    void ensureAgents()
    return () => {
      if (active.current) {
        void window.api.botDraft?.cancel(active.current).catch(() => {})
      }
      active.current = null
    }
  }, [ensureAgents])

  return {
    available: Boolean(agent && window.api.botDraft),
    suggest: async (source) => {
      if (!agent || !window.api.botDraft || active.current) {
        return null
      }
      const requestId = createNonSecureContextUuid()
      active.current = requestId
      const result = await window.api.botDraft
        .generate({
          requestId,
          agent,
          mode: 'team',
          source,
          history: [],
          currentDraft: { name: '', purpose: '' }
        })
        .catch(() => null)
      if (active.current !== requestId) {
        return null
      }
      active.current = null
      return result
    }
  }
}
