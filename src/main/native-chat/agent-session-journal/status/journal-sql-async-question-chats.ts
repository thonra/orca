import type Database from '../../../sqlite/sync-database'
import {
  JOURNAL_ASYNC_QUESTION_INDEX,
  JOURNAL_ASYNC_QUESTION_ROWS
} from '../database/journal-async-question-index'
import { hasJournalLookupIndex } from '../database/journal-sql-index-presence'

/** The chats that ever asked a non-blocking question, open or not; null without the index, as the
 *  lookup would then scan every chat. */
export function readJournalSqlAsyncQuestionChats(
  db: Database.Database,
  sessionIds: readonly string[]
): { kind: 'async-question-chats'; sessionIds: string[] | null } {
  const rows = hasJournalLookupIndex(db, JOURNAL_ASYNC_QUESTION_INDEX)
    ? db
        .prepare(`SELECT value AS id FROM json_each(?) AS chat WHERE EXISTS (
          SELECT 1 FROM journal_items INDEXED BY ${JOURNAL_ASYNC_QUESTION_INDEX}
          WHERE session_id=chat.value AND hidden=0 AND ${JOURNAL_ASYNC_QUESTION_ROWS})`)
        .all(JSON.stringify(sessionIds))
    : null
  return { kind: 'async-question-chats', sessionIds: rows?.map(({ id }) => String(id)) ?? null }
}
