import { expect, it } from 'vitest'
import { agentJournalSubmissionKey } from '../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import { structuredAgentSessionMessageSendMutation } from '../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  HOST_TEST_NOW,
  HOST_TEST_THREAD,
  hostTestMessage,
  hostTestOperationId
} from './structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from './structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

const sessionId = 'bot-group-member-async-answer'
const questionBody = (title: string) =>
  ({
    kind: 'tool-call',
    name: 'request_user_input_async',
    input: { questions: [{ title }] },
    state: 'completed'
  }) as const

it.each([
  ['mention first', false],
  ['answer first', false],
  ['mention first after restart', true]
])('delivers a reserved room answer once with %s', async (order, restart) => {
  const rig = await createQueuedMessageTestRig({ sessionId, restartable: true })
  try {
    rig.host.deps.adapter.steeringMode = () => 'queue'
    const opening = await rig.workingSend()
    await rig.settleAccepted(opening, 'opening')
    let { journal } = await rig.host.conversation(sessionId)
    const turnId = 'turn-opening'
    const turn = { provider: 'codex', threadId: HOST_TEST_THREAD, turnId, ordinal: 2 } as const
    let execution = { fence: 1, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    const lifecycle = {
      kind: 'turn' as const,
      turnId,
      startedAt: HOST_TEST_NOW,
      userItemId: agentJournalSubmissionKey(opening)
    }
    await journal.appendItem(turn, { ...lifecycle, state: 'running' }, execution)
    await journal.appendItem({ ...turn, ordinal: 1 }, questionBody('Which color?'), execution)
    const question = (await journal.reads.statusState()).summary.openAsyncQuestion
    expect(question?.text).toBe('Which color?')
    expect((await rig.host.currentWork(sessionId))?.activeTurnId()).toBe(turnId)
    const queueMention = async () => {
      const mention = rig.send('ordinary room mention', 'queue-if-active')
      expect(await mention.result).toMatchObject({
        ok: true,
        value: { queued: { messageId: mention.id } }
      })
      return mention.id
    }
    const firstMention = order.startsWith('mention first') ? await queueMention() : undefined
    const answer = (color: string) =>
      rig.host.send(
        { callerKey: color },
        {
          ...structuredAgentSessionMessageSendMutation({
            sessionId,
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
    const draft = accepted[0]!
    const mention = firstMention ?? (await queueMention())
    const orderIds = firstMention ? [mention, draft] : [draft, mention]
    expect((await journal.queuedMessages.list()).map((card) => card.messageId)).toEqual(orderIds)
    expect(await rig.handoff(draft)).toBeUndefined()

    if (restart) {
      await rig.crashRestartHostFromDisk()
      journal = (await rig.host.conversation(sessionId)).journal
      expect((await journal.queuedMessages.list()).map((card) => card.messageId)).toEqual(orderIds)
      execution = {
        ...execution,
        fence: rig.store.getConversation(sessionId)!.currentFence
      }
    }
    await journal.appendItem(
      turn,
      { ...lifecycle, state: 'completed', completedAt: HOST_TEST_NOW },
      execution
    )
    if (restart) {
      expect(
        await rig.host.queuedMessagesResume(QUEUED_RIG_CALLER, {
          envelope: {
            ...rig.envelope({}, 'agentSession.queuedMessagesResume', hostTestOperationId()),
            expectedRuntimeFence: rig.store.requireWritableRecord(sessionId).lease.runtimeFence
          }
        })
      ).toMatchObject({ ok: true })
    }
    for (const [index, id] of orderIds.entries()) {
      const lane = index === 0 ? 'first' : 'second'
      await eventually(async () => expect((await rig.handoff(id))?.handedOverAt).toBeDefined())
      if (index === 0) {
        expect(await rig.handoff(orderIds[1]!)).toBeUndefined()
      }
      const handoff = await rig.handoffId(id)
      await rig.settleAccepted(handoff, lane)
      execution = { ...execution, fence: rig.store.getConversation(sessionId)!.currentFence }
      const next = {
        provider: 'codex',
        threadId: HOST_TEST_THREAD,
        turnId: `turn-${lane}`,
        ordinal: 2
      } as const
      if (id === mention) {
        await journal.appendItem({ ...next, ordinal: 1 }, questionBody('Which size?'), execution)
      }
      await journal.appendItem(
        next,
        {
          ...lifecycle,
          turnId: next.turnId,
          userItemId: agentJournalSubmissionKey(handoff),
          state: 'completed',
          completedAt: HOST_TEST_NOW
        },
        execution
      )
    }
    const answerAttempts = await journal.reads.input({ kind: 'linked-to', messageId: draft })
    expect(answerAttempts.submissions).toHaveLength(1)
    expect(answerAttempts.submissions[0]?.dispatchState).toBe('accepted')
    expect((await journal.reads.statusState()).summary.openAsyncQuestion?.text).toBe('Which size?')
  } finally {
    await rig.dispose()
  }
})
