import type { AgentJournalSubmission } from '../agent-session/journal/agent-session-journal-types'
import type { GroupJournal } from './bot-group-turn-takeovers'

const submissionIndexes = new WeakMap<
  readonly AgentJournalSubmission[],
  ReadonlyMap<string, AgentJournalSubmission>
>()

export function indexedSubmissionOf(snapshot: GroupJournal, operationId: string) {
  // A queued card sent again keeps its id; its latest attempt is the one that counts.
  let index = submissionIndexes.get(snapshot.submissions)
  if (!index) {
    const byId = new Map<string, AgentJournalSubmission>()
    for (const submission of snapshot.submissions) {
      byId.set(submission.clientMessageId, submission)
      if (submission.queuedMessageId !== undefined) {
        byId.set(submission.queuedMessageId, submission)
      }
    }
    index = byId
    submissionIndexes.set(snapshot.submissions, index)
  }
  return index.get(operationId)
}

export function latestSubmissionOf(snapshot: GroupJournal, operationId: string) {
  return snapshot.submissions.findLast(
    (submission) =>
      submission.clientMessageId === operationId || submission.queuedMessageId === operationId
  )
}
