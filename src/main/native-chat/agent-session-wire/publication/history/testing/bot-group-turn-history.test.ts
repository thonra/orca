import { expect, it } from 'vitest'
import { botGroupTurnItems } from '../../../../../../shared/bots/bot-group'
import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalMessageItem
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentSessionSendBodyFingerprint } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { readAgentSessionHistory } from '../agent-session-history-page'
import {
  fixture,
  body,
  item,
  IDENTITY,
  journals,
  tick
} from './agent-session-history-contract.test-fixture'

it.each(['direct', 'queued'])(
  'attributes the same %s turn on both sides of the history limit',
  async (lane) => {
    const sessionId = 'bot-group-member-test'
    const clientMessageId = 'run-input'
    const operationId = lane === 'queued' ? 'room-card' : clientMessageId
    const prompt: AgentJournalMessageItem = {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: 'Start' }]
    }
    const journal = await journals.open({
      identity: { ...IDENTITY, sessionId },
      stateDirectory: fixture.root,
      now: tick
    })
    await journal.appendSubmission({
      clientMessageId,
      fence: 1,
      origin: 'host',
      body: prompt,
      payloadFingerprint: agentSessionSendBodyFingerprint(sessionId, prompt),
      ...(lane === 'queued' ? { queuedMessageId: operationId } : {})
    })
    await journal.resolveDispatch({
      clientMessageId,
      fence: 1,
      state: 'accepted',
      providerIdentity: null
    })
    const { itemId: turnItemId } = await journal.appendItem(
      item(0),
      {
        kind: 'turn',
        state: 'running',
        turnId: 'turn-1',
        userItemId: agentJournalSubmissionKey(clientMessageId),
        startedAt: 1000
      },
      { fence: 1, turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    )
    const appendOutput = async (row: number) =>
      journal.appendItem(item(row), body(`output ${row}`), {
        fence: 1,
        turnScope: { kind: 'turn', turnItemId }
      })
    const tail = async () =>
      (await readAgentSessionHistory(journal, { sessionId, direction: 'tail', limit: 4 })).page
    await appendOutput(1)
    await appendOutput(2)
    const control = await tail()
    expect(control.submissions).toHaveLength(1)
    expect(botGroupTurnItems(control, operationId).map((row) => row.body.kind)).toEqual([
      'turn',
      'message',
      'message'
    ])

    for (let row = 3; row <= 5; row++) {
      await appendOutput(row)
    }
    const reopened = await tail()
    expect(reopened.items).toHaveLength(4)
    expect(reopened.submissions).toEqual([])
    expect(reopened.latestTurn).toMatchObject({ itemId: turnItemId, turn: { state: 'running' } })
    expect(botGroupTurnItems(reopened, operationId).map((row) => row.body)).toEqual([
      body('output 2'),
      body('output 3'),
      body('output 4'),
      body('output 5')
    ])
    expect(botGroupTurnItems(reopened, 'queued-follow-up')).toEqual([])
  }
)
