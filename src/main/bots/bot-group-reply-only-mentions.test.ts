import { expect, it, onTestFinished, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { noteBotGroupMemberReply } from './bot-group-latest'
import { runtimeBotGroups } from './bot-group-runtime'
import { groupTurnSnapshot } from './bot-journal-submission.test-fixture'

const journal = vi.hoisted(() => vi.fn())
vi.mock('./hosts/bot-structured-host', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  requireStructuredHost: async () => ({
    journalReads: () => ({ operationWindow: journal, operationSent: async () => true })
  })
}))

const SESSION = 'bot-group-member-critic'

/** Critic answers a person's post by naming Builder; returns what the finished turn woke. */
async function criticNamesBuilder(tools?: NonNullable<Bot['presetTeam']>['tools']) {
  const db = new OrchestrationDb(':memory:')
  onTestFinished(() => db.close())
  const runtime = {
    getOrchestrationDb: () => db,
    getExistingOrchestrationDbForReceipts: () => db,
    bots: {
      assertEnabled: () => {},
      enabled: () => true,
      list: () => [
        {
          id: 'critic',
          name: 'Critic',
          avatar: null,
          agent: 'claude',
          ...(tools ? { presetTeam: { deploymentId: 'team', roleId: 'critic', tools } } : {})
        },
        { id: 'builder', name: 'Builder', avatar: null, agent: 'claude' }
      ]
    },
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: settling a reply only uses these runtime ports.
  const groups = runtimeBotGroups(runtime as unknown as OrcaRuntimeService)
  groups.store.put({
    id: 'room',
    name: 'Release',
    hostId: 'local',
    revision: 1,
    folder: 'release',
    folderWorkspaceId: 'folder:release',
    createdAt: 0,
    members: [
      { botId: 'critic', sessionId: SESSION },
      { botId: 'builder', sessionId: 'bot-group-member-builder' }
    ],
    replyMode: { kind: 'all' }
  })
  groups.store.append({
    id: 'post',
    groupId: 'room',
    author: { kind: 'owner' },
    text: 'Review the parser',
    createdAt: 0,
    turns: [
      {
        botId: 'critic',
        botName: 'Critic',
        avatar: null,
        agent: 'claude',
        sessionId: SESSION,
        operationId: 'post'
      }
    ]
  })
  journal.mockResolvedValueOnce({
    snapshot: groupTurnSnapshot('post', 'success', {
      kind: 'message',
      role: 'assistant',
      blocks: [{ type: 'text', text: '@Builder rewrite the parser' }]
    })
  })
  await noteBotGroupMemberReply(groups.runtime, SESSION, 'post')
  await vi.waitFor(() => expect(groups.deliveries.size).toBe(0))
  return {
    reply: groups.store.message('post')?.turns[0].reply,
    woken: groups.store
      .messages('room')
      .filter(({ mentioned }) => mentioned)
      .flatMap(({ turns }) => turns.map(({ botId }) => botId))
  }
}

it('keeps a reply-only member from waking the member it names', async () => {
  expect(await criticNamesBuilder('reply-only')).toEqual({
    reply: '@Builder rewrite the parser',
    woken: []
  })
})

it.each([
  ['a member outside a preset team', undefined],
  ['a preset team member with tools', 'ask' as const]
])('lets %s wake the member it names', async (_member, tools) => {
  expect((await criticNamesBuilder(tools)).woken).toEqual(['builder'])
})
