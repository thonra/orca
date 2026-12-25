import type { AgentSessionLatestTurn } from '../../../shared/agent-session/agent-session-wire'
import type { AgentJournalSubmission } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { isBotGroupMemberSession } from '../../../shared/bots/bot-group'
import type { JournalSqlScope } from './chat-reads/journal-sql-scope'
import { journalDomainInputForItem } from './status/journal-domain-status-inputs'

export function withJournalBotGroupTurnOpener(
  scope: JournalSqlScope,
  latest: AgentSessionLatestTurn | null | undefined
): typeof latest {
  const key = latest?.turn.userItemId
  if (!latest || !key || key === latest.itemId || !isBotGroupMemberSession(scope.sessionId)) {
    return latest
  }
  const send = journalDomainInputForItem(scope, key) ?? readProviderOpener(scope, key)
  return send?.dispatchState === 'accepted' && send.answeredInTurn?.via !== 'steer'
    ? { ...latest, openerOperationId: send.queuedMessageId ?? send.clientMessageId }
    : latest
}

function readProviderOpener(
  scope: JournalSqlScope,
  key: string
): AgentJournalSubmission | undefined {
  // Provider echoes can share a key with later steers. Use the first send that opened it.
  const row = scope.db
    .prepare(`SELECT payload_json FROM journal_submission_attempts
    INDEXED BY journal_submission_provider_item
    WHERE session_id=? AND epoch=? AND provider_item_id=? AND current=1
    AND dispatch_state='accepted' AND steer_turn_item_id IS NULL
    ORDER BY ordinal LIMIT 1`)
    .get(...scope.prefix, key)
  return row ? scope.decode<AgentJournalSubmission>(scope.examined(row).payload_json) : undefined
}
