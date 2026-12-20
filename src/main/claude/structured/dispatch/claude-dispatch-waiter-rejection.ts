import { forgetRetiredWaiter, forgetWaiter } from './claude-structured-dispatch-waiters'
import type { ClaudeDispatchWaiter } from '../claude-structured-dispatch-state'
import type { ClaudeSession } from '../claude-structured-session-state'
import type { ClaudeLateDispatchSettlement } from '../turns/claude-replay-turn-resolution'
import { claudeDispatchRejection } from './claude-structured-dispatch-content'
import type { SubmissionRejectionFact } from '../../../../shared/agent-session/failures/agent-session-failure'

export function rejectClaudeDispatchWaiters(
  session: ClaudeSession,
  uuids: readonly string[],
  fact: SubmissionRejectionFact,
  onSettledLate?: ClaudeLateDispatchSettlement
): void {
  const named = new Set(uuids)
  const activeWaiters = session.dispatchWaiters.filter((waiter) => named.has(waiter.sentUuid))
  const retiredWaiters = session.retiredDispatchWaiters.filter((waiter) =>
    named.has(waiter.sentUuid)
  )
  // Release and report each waiter together to preserve host ownership.
  const report = (waiter: ClaudeDispatchWaiter): void => {
    if (waiter.clientMessageId) {
      onSettledLate?.({
        clientMessageId: waiter.clientMessageId,
        state: 'rejected',
        unrun: true,
        ...claudeDispatchRejection(fact)
      })
    }
  }
  for (const waiter of activeWaiters) {
    forgetWaiter(session, waiter)
    waiter.resolve(null)
    report(waiter)
  }
  for (const waiter of retiredWaiters) {
    forgetRetiredWaiter(session, waiter)
    report(waiter)
  }
}
