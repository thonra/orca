import type { AgentSessionLatestTurn } from '../agent-session/agent-session-wire'
import { agentJournalSubmissionKey } from '../agent-session/journal/agent-session-journal-item-key'

export function botGroupLatestTurnForOperation(
  latest: AgentSessionLatestTurn | null | undefined,
  operationId: string
): AgentSessionLatestTurn | undefined {
  if (!latest) {
    return undefined
  }
  const matches =
    latest.openerOperationId === undefined
      ? latest.turn.userItemId === agentJournalSubmissionKey(operationId)
      : latest.openerOperationId === operationId
  return matches ? latest : undefined
}
