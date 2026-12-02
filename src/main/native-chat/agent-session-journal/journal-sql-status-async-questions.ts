import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../shared/agent-session/journal/agent-session-journal-types'
import {
  isStructuredAgentSessionAsyncQuestionRow,
  newestOpenStructuredAgentSessionAsyncQuestion
} from '../../../shared/agent-session/view/structured-agent-session-async-questions'
import { projectStructuredAgentSessionMessages } from '../../../shared/agent-session/view/structured-agent-session-message-projection'
import { isDeliveredNativeChatUserMessage } from '../../../shared/native-chat/input/questions/native-chat-ask-answer'
import type { AgentSessionAwaitedQuestion } from '../../../shared/agent-session/agent-session-wire'
import { isBotGroupMemberSession } from '../../../shared/bots/bot-group'
import { compareAgentJournalItems } from '../../../shared/agent-session/journal/agent-session-journal-position'
import type { JournalSqlStatusContext } from './journal-sql-status-context'
import type { JournalStatusPosition } from './journal-status-items'
import { JOURNAL_ASYNC_ANSWER_ID } from './database/journal-async-question-index'
import { journalDomainSubmission } from './journal-domain-status-inputs'
import { asyncAnswerRejectedBeforeDelivery } from './queued-messages/journal-queue-fold'

export function journalSqlAsyncQuestionIsOpen(
  state: JournalSqlStatusContext,
  itemId: string,
  skippedThrough: string | undefined
): boolean {
  const floor = state.select({ kind: 'clear' })[Symbol.iterator]().next().value?.item.sequence ?? 0
  return (
    skippedThrough !== itemId &&
    readJournalSqlOpenAsyncQuestion(state, floor, skippedThrough)?.itemId === itemId
  )
}

/** Keep a reservation unless the linked dispatch proves the provider never received the answer. */
export function journalSqlHasAsyncQuestionAnswer(
  state: JournalSqlStatusContext,
  itemId: string
): boolean {
  const { scope } = state
  const rows = scope.db
    .prepare(`SELECT state,json_extract(payload_json,'$.consumedAs') AS handoff
      FROM journal_queue_cards WHERE session_id=? AND epoch=?
      AND state IN ('waiting','returned','dispatched') AND ${JOURNAL_ASYNC_ANSWER_ID}=?`)
    .all(...scope.prefix, itemId)
  return rows.some(({ state: queueState, handoff }) => {
    if (queueState === 'waiting') {
      return true
    }
    const input = typeof handoff === 'string' ? journalDomainSubmission(scope, handoff) : undefined
    return !input || !asyncAnswerRejectedBeforeDelivery(input)
  })
}

/** After admission, other posts and newer questions cannot take this occurrence's answer away. */
export function journalSqlQueuedAsyncQuestionIsCurrent(
  state: JournalSqlStatusContext,
  itemId: string,
  skippedThrough: string | undefined
): boolean {
  const question = state.displayed(itemId)
  return skippedThrough !== itemId && question !== null && question.sequence > state.contextFloor()
}

/** The shared rule over only the rows it needs: question rows newest first from their index, and
 *  the person's messages after each, until one is open or a delivered message answers the rest.
 *  Another agent's messages answer nothing, so SQL leaves them out unread. */
export function readJournalSqlOpenAsyncQuestion(
  state: JournalSqlStatusContext,
  floor: number,
  skippedThrough?: string
): AgentSessionAwaitedQuestion | undefined {
  const room = isBotGroupMemberSession(state.scope.sessionId)
  const skipped = room && skippedThrough ? state.item(skippedThrough) : undefined
  let later: AgentJournalRenderItem[] = []
  const submissions: AgentJournalSubmission[] = []
  let before: JournalStatusPosition | undefined
  for (const candidate of state.select({ kind: 'async-question-candidates', floor })) {
    const question = state.displayed(candidate.item.itemId)
    // Skip prose rows that only mention the tool name before querying person messages after them.
    const ask = question && newestOpenStructuredAgentSessionAsyncQuestion([question], [])
    if (!question || !ask) {
      continue
    }
    if (room) {
      if (skipped && compareAgentJournalItems(question, skipped) <= 0) {
        return undefined
      }
      if (!journalSqlHasAsyncQuestionAnswer(state, ask.itemId)) {
        return ask
      }
      continue
    }
    const after = candidate.position
    // Oldest first: a question is usually answered right after it, ahead of any agent traffic.
    const segment: AgentJournalRenderItem[] = []
    for (const { item } of state.select({
      kind: 'users',
      floor,
      fromPerson: true,
      after,
      before
    })) {
      const displayed = state.displayed(item.itemId)
      if (!displayed || !isStructuredAgentSessionAsyncQuestionRow(displayed)) {
        continue
      }
      const submission = state.inputForItem(displayed.itemId)
      const [message] = projectStructuredAgentSessionMessages(
        [displayed],
        [],
        submission ? [submission] : []
      )
      if (message && isDeliveredNativeChatUserMessage(message)) {
        return undefined
      }
      segment.push(displayed)
      if (submission) {
        submissions.push(submission)
      }
    }
    later = [...segment, ...later]
    before = after
    const open = newestOpenStructuredAgentSessionAsyncQuestion([question, ...later], submissions)
    if (open) {
      return open
    }
  }
  return undefined
}
