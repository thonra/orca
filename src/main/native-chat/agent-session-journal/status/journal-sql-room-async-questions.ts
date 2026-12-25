import type { AgentSessionAwaitedQuestion } from '../../../../shared/agent-session/agent-session-wire'
import { compareAgentJournalItems } from '../../../../shared/agent-session/journal/agent-session-journal-position'
import type {
  AgentJournalMessageItem,
  AgentJournalRenderItem
} from '../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  awaitedStructuredAgentSessionAsyncQuestion,
  isStructuredAgentSessionAsyncQuestionRow
} from '../../../../shared/agent-session/view/structured-agent-session-async-questions'
import { projectStructuredAgentSessionMessages } from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { scanPendingAsks } from '../../../../shared/native-chat/input/native-chat-ask'
import { askAnswerQuote } from '../../../../shared/native-chat/input/questions/native-chat-ask-answer'
import { journalDomainQueueRow } from '../journal-domain-queue-rows'
import type { JournalSqlStatusContext } from './journal-sql-status-context'
import type { JournalStatusPosition } from './journal-status-items'

type RoomQuestion = {
  item: AgentJournalRenderItem
  position: JournalStatusPosition
  ask: AgentSessionAwaitedQuestion
  quotes: Set<string>
  ambiguous: boolean
}

function* roomQuestions(state: JournalSqlStatusContext, floor: number): Generator<RoomQuestion> {
  for (const candidate of state.select({ kind: 'async-question-candidates', floor })) {
    const item = state.displayed(candidate.item.itemId)
    if (!item || !isStructuredAgentSessionAsyncQuestionRow(item)) {
      continue
    }
    const { contributors } = scanPendingAsks(projectStructuredAgentSessionMessages([item], [], []))
    const newest = contributors.at(-1)
    if (newest) {
      const headings = contributors.flatMap(({ questions }) => questions.map(askAnswerQuote))
      const quotes = new Set(headings)
      yield {
        item,
        position: candidate.position,
        ask: awaitedStructuredAgentSessionAsyncQuestion(newest),
        quotes,
        ambiguous: quotes.size !== headings.length
      }
    }
  }
}

export function readJournalSqlRoomAsyncQuestion(
  state: JournalSqlStatusContext,
  floor: number,
  skippedThrough: string | undefined,
  reserved: (itemId: string) => boolean
): AgentSessionAwaitedQuestion | undefined {
  const skipped = skippedThrough ? state.item(skippedThrough) : undefined
  let legacyAnswers: Set<string> | undefined
  for (const question of roomQuestions(state, floor)) {
    if (skipped && compareAgentJournalItems(question.item, skipped) <= 0) {
      return undefined
    }
    const { ask } = question
    if (reserved(ask.itemId)) {
      continue
    }
    if (question.ambiguous) {
      return ask
    }
    if (!legacyAnswers && !roomReplies(state, floor, question).next().done) {
      legacyAnswers = matchedRoomReplies([...roomQuestions(state, floor)].toReversed(), [
        ...roomReplies(state, floor)
      ])
    }
    if (!legacyAnswers?.has(ask.itemId)) {
      return ask
    }
  }
  return undefined
}

type RoomReply = { admittedThrough: number; quotes: Set<string> }

function* roomReplies(
  state: JournalSqlStatusContext,
  floor: number,
  candidate?: RoomQuestion
): Generator<RoomReply> {
  for (const { item } of state.select({
    kind: 'users',
    floor,
    fromPerson: true,
    roomQuote: true,
    after: candidate?.position
  })) {
    const displayed = state.displayed(item.itemId)
    if (
      !displayed ||
      !isStructuredAgentSessionAsyncQuestionRow(displayed) ||
      displayed.body.kind !== 'message' ||
      displayed.body.origin !== undefined ||
      displayed.body.sentAs !== undefined ||
      displayed.body.memorySource !== undefined
    ) {
      continue
    }
    const submission = state.inputForItem(item.itemId)
    if (submission?.dispatchState !== 'accepted' || submission.source?.kind === 'agent') {
      continue
    }
    const { scope } = state
    const card = submission.queuedMessageId
      ? journalDomainQueueRow(scope.db, scope, submission.queuedMessageId)?.card
      : undefined
    // A tagged answer is authoritative only for its own occurrence. A queued reply's handoff
    // may follow a newer question, so use its original position before delivery.
    const admittedThrough = submission.queuedMessageId
      ? card?.queuedAt?.sequence
      : submission.submittedSequence === undefined
        ? undefined
        : submission.submittedSequence - 1
    if (
      admittedThrough === undefined ||
      (card &&
        (card.asyncQuestionItemId ||
          card.queuedAt?.epoch !== scope.epoch ||
          card.consumedAs !== submission.clientMessageId))
    ) {
      continue
    }
    const quotes = roomReplyQuotes(displayed.body)
    if (
      quotes.size > 0 &&
      (!candidate ||
        (admittedThrough >= candidate.position.sequence &&
          [...quotes].some((quote) => candidate.quotes.has(quote))))
    ) {
      yield { admittedThrough, quotes }
    }
  }
}

function roomReplyQuotes(body: AgentJournalMessageItem): Set<string> {
  const text = body.blocks
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .replaceAll('\r\n', '\n')
  const instruction = legacyRoomInstruction(text)
  const paragraphs = instruction?.split('\n\n') ?? []
  return new Set(
    paragraphs.flatMap((paragraph, index) => {
      const answer = paragraphs[index + 1]?.trim()
      return /^> [^\n]+$/.test(paragraph) && answer && !answer.startsWith('>')
        ? [`${paragraph}\n\n`]
        : []
    })
  )
}

function legacyRoomInstruction(text: string): string | undefined {
  if (text.startsWith('> ')) {
    return text
  }
  // In the old room envelope, only the current owner's post follows the serialized history.
  const historyEnd = '\n</quoted_room_history>\n\n'
  const historyBoundary = text.indexOf(historyEnd)
  if (!text.startsWith('You are responding in the shared group ') || historyBoundary === -1) {
    return undefined
  }
  const current = text.slice(historyBoundary + historyEnd.length)
  return /^Original human instruction \(room message [^\n)]+\):\n([\s\S]*)/.exec(current)?.[1]
}

/** Only assign unambiguous quotes at the post's admission position, even when delivery was later. */
function matchedRoomReplies(questions: RoomQuestion[], replies: RoomReply[]): Set<string> {
  const answered = new Set<string>()
  const byQuote = new Map<string, Set<RoomQuestion>>()
  const remaining = new Map<RoomQuestion, Set<string>>()
  let unread = 0
  for (const reply of replies.sort((a, b) => a.admittedThrough - b.admittedThrough)) {
    while (questions[unread] && questions[unread].position.sequence <= reply.admittedThrough) {
      const question = questions[unread++]
      remaining.set(question, new Set(question.quotes))
      for (const quote of question.quotes) {
        const candidates = byQuote.get(quote) ?? new Set<RoomQuestion>()
        candidates.add(question)
        byQuote.set(quote, candidates)
      }
    }
    const matched = new Set<RoomQuestion>()
    for (const quote of reply.quotes) {
      const candidates = byQuote.get(quote)
      const question = candidates?.size === 1 ? candidates.values().next().value : undefined
      if (question) {
        remaining.get(question)?.delete(quote)
        matched.add(question)
      }
    }
    for (const question of matched) {
      if (!question.ambiguous && remaining.get(question)?.size === 0) {
        answered.add(question.ask.itemId)
        remaining.delete(question)
        for (const quote of question.quotes) {
          byQuote.get(quote)?.delete(question)
        }
      }
    }
  }
  return answered
}
