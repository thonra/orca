import { expect, it } from 'vitest'
import { agentJournalSubmissionKey } from '../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import { structuredAgentSessionMessageSendMutation } from '../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  HOST_TEST_NOW,
  HOST_TEST_SESSION,
  HOST_TEST_THREAD,
  hostTestMessage,
  hostTestOperationId
} from './structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from './structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

it('admits one answer for a waiting occurrence when the active turn cannot take it', async () => {
  const rig = await createQueuedMessageTestRig()
  try {
    rig.host.deps.adapter.steeringMode = () => 'queue'
    const opening = await rig.workingSend()
    await rig.settleAccepted(opening, 'opening')
    const { journal } = await rig.host.conversation(HOST_TEST_SESSION)
    const turnId = 'turn-opening'
    const turn = { provider: 'codex', threadId: HOST_TEST_THREAD, turnId, ordinal: 2 } as const
    const execution = { fence: 1, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    const lifecycle = {
      kind: 'turn' as const,
      turnId,
      startedAt: HOST_TEST_NOW,
      userItemId: agentJournalSubmissionKey(opening)
    }
    await journal.appendItem(turn, { ...lifecycle, state: 'running' }, execution)
    await journal.appendItem(
      { ...turn, ordinal: 1 },
      {
        kind: 'tool-call',
        name: 'request_user_input_async',
        input: { questions: [{ title: 'Which color?' }] },
        state: 'completed'
      },
      execution
    )
    const question = (await journal.reads.statusState()).summary.openAsyncQuestion
    expect(question?.text).toBe('Which color?')
    expect((await rig.host.currentWork(HOST_TEST_SESSION))?.activeTurnId()).toBe(turnId)
    const answer = (color: string) =>
      rig.host.send(
        { callerKey: color },
        {
          ...structuredAgentSessionMessageSendMutation({
            sessionId: HOST_TEST_SESSION,
            clientOperationId: hostTestOperationId(),
            expectedRuntimeFence: 1,
            body: hostTestMessage(`> Which color?\n\n${color}`)
          }),
          personsMessage: true,
          expectedAsyncQuestionItemId: question!.itemId
        }
      )
    const results = await Promise.all([answer('Blue'), answer('Green')])
    const accepted = results.flatMap((result) =>
      result.ok && 'queued' in result.value ? [result.value.queued.messageId] : []
    )
    expect(accepted).toHaveLength(1)
    const [draft] = accepted
    expect(await journal.queuedMessages.get(draft!)).toMatchObject({ state: 'waiting' })
    expect(await rig.handoff(draft!)).toBeUndefined()
    await journal.appendItem(
      turn,
      { ...lifecycle, state: 'completed', completedAt: HOST_TEST_NOW },
      execution
    )
    await eventually(async () => expect((await rig.handoff(draft!))?.handedOverAt).toBeDefined())
  } finally {
    await rig.dispose()
  }
})
