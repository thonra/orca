import { useCallback, useState } from 'react'
import type { BotGroupLiveReader } from '../../../src/shared/bots/bot-group'
import type { StructuredMobileSession } from '../session/native-chat/agent-session/mobile-structured-agent-session-contract'

export type MobileBotGroupSession = StructuredMobileSession & {
  groupTurnItems: BotGroupLiveReader
}
export function useMobileBotGroupSessions() {
  const [sessions, setSessions] = useState<ReadonlyMap<string, MobileBotGroupSession>>(new Map())
  const report = useCallback(
    (id: string, session: MobileBotGroupSession | null) =>
      setSessions((previous) => {
        const next = new Map(previous)
        if (session) {
          next.set(id, session)
        } else {
          next.delete(id)
        }
        return next
      }),
    []
  )
  return { sessions, report }
}
