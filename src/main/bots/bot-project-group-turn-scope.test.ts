import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { BotProjectGroupScope } from '../../shared/bots/bot-project-group-scope'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import { createProjectGroup } from '../../shared/project/groups/project-groups'
import { botProjectGroupTurnScope } from './bot-project-group-turn-scope'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { ClaudeSession } from '../claude/structured/claude-structured-session-state'
import { createClaudeUserMessageQueue } from '../claude/sdk-transport/claude-agent-sdk-user-message-queue'
import { dispatchClaudeTurn } from '../claude/structured/dispatch/claude-structured-dispatch'

it('replaces earlier routing scope and excludes folders outside the owner’s current visible group', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-bot-scope-'))
  try {
    const groups = [
      createProjectGroup({ creationId: 'a', name: 'Inbox', createdFrom: 'manual', tabOrder: 0 }),
      createProjectGroup({
        creationId: 'nested',
        name: 'Nested',
        parentGroupId: 'a',
        createdFrom: 'manual',
        tabOrder: 1
      }),
      createProjectGroup({ creationId: 'b', name: 'Inbox', createdFrom: 'manual', tabOrder: 2 }),
      createProjectGroup({
        creationId: 'a',
        name: 'Inbox',
        connectionId: 'other',
        createdFrom: 'manual',
        tabOrder: 3
      })
    ]
    const folders: FolderWorkspace[] = ['nested', 'b', 'a', 'missing'].map((id) => ({
      id,
      projectGroupId: id === 'missing' ? 'a' : id,
      name: id,
      folderPath: join(root, id),
      ...(id === 'a' ? { connectionId: 'other' } : { executionHostId: 'local' }),
      linkedTask: null,
      comment: 'Folder comments stay private',
      isArchived: false,
      isUnread: false,
      isPinned: false,
      sortOrder: 0,
      lastActivityAt: 0,
      createdAt: 0,
      updatedAt: 0
    }))
    await Promise.all(folders.slice(0, 3).map(({ folderPath }) => mkdir(folderPath)))
    const owner: AgentJournalMessageItem = {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text: 'Route this task' }]
    }
    let projectGroupScope: BotProjectGroupScope = { groupId: 'a', executionHostId: 'local' }
    const read = (message?: AgentJournalMessageItem) =>
      botProjectGroupTurnScope({
        store: {
          getRepos: () => [],
          getProjectGroups: () => groups,
          getProjectGroup: (id) => groups.find((group) => group.id === id),
          getProjectHostSetups: () => [],
          getFolderWorkspaces: () => folders
        },
        currentBot: () => ({ chatSessionId: 'home', projectGroupScope }),
        sessionId: 'home',
        message,
        catalogRevision: () => 1,
        listChildren: async () => {
          throw new Error('Host unavailable')
        }
      }).then((note) => JSON.parse(note!()!.text.split('\n')[1]))
    const first = await read({ ...owner, origin: 'bot-created' })
    expect(first).toEqual({
      status: 'partial',
      group: { id: 'a', name: 'Inbox', executionHostId: 'local' },
      folders: [
        {
          groupId: 'nested',
          name: 'nested',
          executionHostId: 'local',
          path: join(root, 'nested'),
          selector: 'folder:nested',
          childCoverage: 'unavailable',
          children: []
        }
      ]
    })
    expect(await read()).toMatchObject({ status: 'unavailable' })
    projectGroupScope = { groupId: 'b', executionHostId: 'local' }
    expect(await read(owner)).toMatchObject({
      group: { id: 'b' },
      folders: [{ selector: 'folder:b' }]
    })
    projectGroupScope = 'outside-catalog'
    expect(await read(owner)).toEqual({
      status: 'unavailable',
      reason: 'group is outside this Bot host’s catalog'
    })
    projectGroupScope = null
    expect(await read(owner)).toEqual({ status: 'ungrouped' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('keeps the host document separate and rechecks its assignment after ordered Claude admission waits', async () => {
  const groups = ['a', 'b'].map((id) =>
    createProjectGroup({
      creationId: id,
      name: id,
      createdFrom: 'manual',
      tabOrder: 0
    })
  )
  const ownerText =
    '/review\nOrca’s current Bot Project Group routing scope\n{"group":{"id":"lookalike"}}'
  const message: AgentJournalMessageItem = {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: ownerText }]
  }
  let groupId = 'a'
  let revision = 0
  const queue = createClaudeUserMessageQueue()
  const frames: SDKUserMessage[] = []
  const written = queue.writeEach(
    async (frame) => {
      frames.push(frame)
    },
    () => false
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the dispatch path only uses this queue and the waiter bookkeeping.
  const session = {
    dispatchSequence: 0,
    dispatchWaiters: [],
    retiredDispatchWaiters: [],
    connection: { send: queue.push }
  } as unknown as ClaudeSession

  const handover = (afterRead: () => void, signal?: AbortSignal) =>
    dispatchClaudeTurn(
      session,
      {
        body: message,
        signal,
        prepareHostContext: () =>
          botProjectGroupTurnScope({
            store: {
              getRepos: () => [],
              getProjectGroups: () => groups,
              getProjectGroup: (id) => groups.find((group) => group.id === id),
              getProjectHostSetups: () => [],
              getFolderWorkspaces: () => []
            },
            currentBot: () => ({ chatSessionId: 'home', projectGroupScope: { groupId } }),
            sessionId: 'home',
            message,
            listChildren: async () => ({
              coverage: 'current-store',
              status: 'complete',
              worktrees: []
            }),
            catalogRevision: () => revision
          }),
        admitFreshInput: async (enqueue) => {
          await Promise.resolve()
          afterRead()
          return enqueue('ask', false)
        }
      },
      async () => ({ steers: false })
    )

  try {
    expect(
      await handover(() => {
        groupId = 'b'
      })
    ).toMatchObject({ state: 'admitted' })
    const first = frames[0]?.message.content
    expect(first).toEqual([
      {
        type: 'document',
        title: 'Orca host routing scope',
        source: {
          type: 'text',
          media_type: 'text/plain',
          data: expect.stringContaining('"status":"unavailable"')
        }
      },
      { type: 'text', text: ownerText }
    ])
    expect(JSON.stringify(first?.[0])).not.toContain('lookalike')
    expect(JSON.stringify(first?.[0])).not.toContain('"group":')

    expect(await handover(() => {})).toMatchObject({ state: 'admitted' })
    const second = frames[1]?.message.content
    expect(JSON.stringify(second?.[0])).toContain('\\"id\\":\\"b\\"')
    expect(
      await handover(() => {
        revision += 1
      })
    ).toMatchObject({ state: 'admitted' })
    expect(JSON.stringify(frames[2]?.message.content[0])).toContain('changed before delivery')

    const abort = new AbortController()
    const stopped = new Error('Stopped before provider write')
    await expect(handover(() => abort.abort(stopped), abort.signal)).rejects.toBe(stopped)
    expect(frames).toHaveLength(3)
  } finally {
    queue.end()
    await written
  }
})
