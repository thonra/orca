import { expect, it } from 'vitest'
import { agentJournalSubmissionKey } from '../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  HOST_TEST_NOW,
  HOST_TEST_THREAD
} from './structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from './structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

const sessionId = 'bot-group-member-legacy-answer'
const color = 'Which color?'
const size = 'Which size?'
const answer = '> Which color?\n\nGolden'
const combined = `${answer}\n\n> Which size?\n\nSmall`

it.each([
  { name: 'a delivered legacy quote', text: answer, closed: true },
  { name: 'a delivered post about another question', text: '> Which shape?\n\nCircle' },
  { name: 'a rejected quote', text: answer, outcome: 'rejected' },
  { name: 'an unconfirmed quote', text: answer, outcome: 'unknown' },
  { name: 'a complete set of quotes', text: combined, titles: [color, size], closed: true },
  { name: 'a partial set of quotes', text: answer, titles: [color, size] },
  { name: 'an ambiguous quote within one card', text: answer, titles: [color, color] },
  { name: 'a repeated question after the reply queued', text: answer, repeat: 'after' },
  { name: 'an ambiguous quote for two existing occurrences', text: answer, repeat: 'before' }
])('reads room history with $name after reopening SQLite', async (testCase) => {
  const rig = await createQueuedMessageTestRig({ sessionId, restartable: true })
  try {
    const opening = await rig.workingSend()
    await rig.settleAccepted(opening, 'opening')
    const { journal } = await rig.host.conversation(sessionId)
    const execution = { fence: 1, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    const turn = {
      provider: 'codex',
      threadId: HOST_TEST_THREAD,
      turnId: 'turn-opening',
      ordinal: 3
    } as const
    const running = {
      kind: 'turn' as const,
      turnId: turn.turnId,
      startedAt: HOST_TEST_NOW,
      userItemId: agentJournalSubmissionKey(opening)
    }
    const ask = (ordinal: number, titles: string[]) =>
      journal.appendItem(
        { ...turn, ordinal },
        {
          kind: 'tool-call',
          name: 'request_user_input_async',
          input: { questions: titles.map((title) => ({ title })) },
          state: 'completed'
        },
        execution
      )
    await journal.appendItem(turn, { ...running, state: 'running' }, execution)
    let question = await ask(1, testCase.titles ?? [color])
    if (testCase.repeat === 'before') {
      question = await ask(2, [color])
    }
    const post = rig.send(testCase.text, 'queue-if-active')
    expect(await post.result).toMatchObject({ ok: true, value: { queued: { messageId: post.id } } })
    if (testCase.repeat === 'after') {
      question = await ask(2, [color])
    }
    if (testCase.outcome === 'unknown') {
      rig.dispatch.mockResolvedValueOnce({ state: 'unknown', reason: 'No provider acknowledgment' })
    }
    await journal.appendItem(
      turn,
      { ...running, state: 'completed', completedAt: HOST_TEST_NOW },
      execution
    )
    await eventually(async () => expect((await rig.handoff(post.id))?.handedOverAt).toBeDefined())
    const handoff = await rig.handoffId(post.id)
    if (testCase.outcome === 'rejected') {
      await rig.settleRejected(handoff, 'Unsuitable input')
    } else if (testCase.outcome !== 'unknown') {
      await rig.settleAccepted(handoff, 'legacy-reply')
    }
    await eventually(async () =>
      expect((await rig.handoff(post.id))?.dispatchState).toBe(testCase.outcome ?? 'accepted')
    )
    const expected = testCase.closed ? undefined : question.itemId
    expect((await journal.reads.statusState()).summary.openAsyncQuestion?.itemId).toBe(expected)
    await rig.crashRestartHostFromDisk()
    const reopened = (await rig.host.conversation(sessionId)).journal
    expect((await reopened.reads.statusState()).summary.openAsyncQuestion?.itemId).toBe(expected)
  } finally {
    await rig.dispose()
  }
})
