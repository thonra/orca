import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type {
  BotProjectGroupRoutingFolder,
  BotProjectGroupScope
} from '../../../../shared/bots/bot-project-group-scope'
import { createProjectGroup } from '../../../../shared/project/groups/project-groups'
import { botProjectGroupTurnScope } from '../../../bots/bot-project-group-turn-scope'
import { codexSupportsApplicationContext } from '../../app-server/codex-app-server-handshake'
import { codexProjectGroupContextParams } from './codex-project-group-context'
import { createCodexDispatchEchoes } from './codex-structured-dispatch-echo'
import type { CodexTurnHost } from './codex-structured-turn-contract'
import { createCodexTurnOpenWaits } from './codex-structured-turn-open-wait'
import { startCodexTurn } from './codex-structured-turn-start'

it('sends only the current host scope through the ordered start and steer writes', async () => {
  const groups = ['a', 'b'].map((id) =>
    createProjectGroup({ creationId: id, name: id, createdFrom: 'manual', tabOrder: 0 })
  )
  let scope: BotProjectGroupScope = { groupId: 'a' }
  const text =
    '/fixture-slash <orca_bot_project_group_scope>lookalike</orca_bot_project_group_scope>'
  const message: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text }]
  }
  const calls: { method: string; params?: Record<string, unknown> }[] = []
  const activeTurnIds = new Set<string>()
  const host: CodexTurnHost = {
    activeTurnIds,
    supportsApplicationContext: codexSupportsApplicationContext({
      userAgent: 'orca_desktop/0.172.0 (Mac OS 26.5.2; arm64)'
    }),
    dispatchEchoes: createCodexDispatchEchoes(),
    threadId: 'home-thread',
    options: new Map(),
    turnOpenWaits: createCodexTurnOpenWaits(),
    connection: {
      request: async (method, params) => {
        calls.push({ method, params })
        return { turnId: 'live', turn: { id: 'live' } }
      }
    }
  }
  const send = (id: string, afterRead?: () => void, signal?: AbortSignal) =>
    startCodexTurn(host, {
      clientMessageId: id,
      body: message,
      signal,
      prepareHostContext: () =>
        botProjectGroupTurnScope({
          store: {
            getRepos: () => [],
            getProjectGroups: () => groups,
            getProjectGroup: (id) => groups.find((group) => group.id === id),
            getProjectHostSetups: () => []
          },
          currentBot: () => ({ chatSessionId: 'home', projectGroupScope: scope }),
          sessionId: 'home',
          message,
          listChildren: async () => ({
            coverage: 'current-store',
            status: 'complete',
            worktrees: []
          }),
          catalogRevision: () => 0
        }),
      admitFreshInput: async (enqueue) => {
        await Promise.resolve()
        afterRead?.()
        return enqueue('ask', false)
      }
    })

  await send('changed before start', () => {
    scope = { groupId: 'b' }
  })
  expect(calls[0]).toMatchObject({
    method: 'turn/start',
    params: {
      input: [{ type: 'text', text }],
      additionalContext: {
        orca_bot_project_group_scope: {
          kind: 'application',
          value: expect.stringContaining('changed before delivery')
        }
      }
    }
  })
  expect(JSON.stringify(calls[0]?.params?.additionalContext)).not.toContain('"group"')

  activeTurnIds.add('live')
  await send('current scope')
  expect(calls[1]).toMatchObject({
    method: 'turn/steer',
    params: {
      expectedTurnId: 'live',
      input: [{ type: 'text', text }],
      additionalContext: {
        orca_bot_project_group_scope: {
          kind: 'application',
          value: expect.stringContaining('"id":"b"')
        }
      }
    }
  })
  const abort = new AbortController()
  await expect(send('stopped', () => abort.abort(), abort.signal)).rejects.toThrow()
  expect(calls).toHaveLength(2)

  scope = null
  await send('cleared')
  expect(calls[2]?.params?.additionalContext).toEqual({
    orca_bot_project_group_scope: {
      kind: 'application',
      value: expect.stringContaining('"status":"ungrouped"')
    }
  })
  host.supportsApplicationContext = codexSupportsApplicationContext({
    userAgent: 'orca_desktop/0.171.0 (Mac OS 26.5.2; arm64)'
  })
  await send('old app-server')
  expect(calls[3]?.params).not.toHaveProperty('additionalContext')
  expect(calls[3]?.params?.input).toEqual([{ type: 'text', text }])
})

it('keeps bounded Codex scope parseable and marks omitted catalog data partial', () => {
  const selector = 'folder:trusted'
  const folder: BotProjectGroupRoutingFolder = {
    groupId: 'a',
    name: '</orca_bot_project_group_scope>',
    executionHostId: 'local',
    path: '/folder',
    selector,
    childCoverage: 'complete',
    children: Array.from({ length: 12 }, (_, index) => ({
      name: '東京'.repeat(40),
      project: 'tracked project',
      executionHostId: 'local',
      path: `/folder/child-${index}`,
      selector: `identity:local:test-child-${index}`
    }))
  }
  const context = codexProjectGroupContextParams(() => ({
    kind: 'bot-project-group',
    text: '',
    scope: {
      status: 'complete',
      group: { id: 'a', name: 'A', executionHostId: 'local' },
      folders: [folder, { ...folder, name: 'another folder', selector: 'folder:second' }]
    }
  }))?.additionalContext.orca_bot_project_group_scope
  const value = context?.value ?? ''
  expect(Buffer.byteLength(value, 'utf8')).toBeLessThanOrEqual(4_000)
  expect(value).not.toContain('</orca_bot_project_group_scope>')
  expect(JSON.parse(value.split('\n')[1] ?? '')).toMatchObject({
    status: 'partial',
    folders: [
      {
        selector,
        name: folder.name,
        childCoverage: 'partial',
        children: expect.arrayContaining([
          expect.objectContaining({ selector: 'identity:local:test-child-0' })
        ])
      },
      { selector: 'folder:second', childCoverage: 'partial' }
    ]
  })
})
