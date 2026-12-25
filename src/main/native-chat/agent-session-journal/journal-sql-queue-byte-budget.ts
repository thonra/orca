import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import type { JournalSqlScope } from './chat-reads/journal-sql-scope'
import {
  queuedMessagePublishedBytesRefusal,
  publishedQueuedBodyBytes
} from './queued-messages/queued-message-published-bytes'

export function journalSqlQueueByteBudgetRefusal(
  scope: JournalSqlScope,
  body: AgentJournalMessageItem,
  fromPerson: boolean,
  carriedIds: readonly string[]
) {
  const queuedBytes = Number(
    scope.db
      .prepare(`SELECT COALESCE(SUM(length(CAST(json_extract(payload_json,'$.body') AS BLOB))),0) AS bytes
      FROM journal_queue_cards WHERE session_id=? AND epoch=? AND state IN ('waiting','returned')
        AND message_id NOT IN (SELECT value FROM json_each(?))`)
      .get(...scope.prefix, JSON.stringify(carriedIds))!.bytes
  )
  return queuedMessagePublishedBytesRefusal(
    queuedBytes + publishedQueuedBodyBytes(body),
    fromPerson
  )
}
