import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { BotProjectGroupScope } from '../../shared/bots/bot-project-group-scope'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import { createProjectGroup } from '../../shared/project/groups/project-groups'
import { botProjectGroupTurnScope } from './bot-project-group-turn-scope'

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
          getFolderWorkspaces: () => folders
        },
        currentBot: () => ({ chatSessionId: 'home', projectGroupScope }),
        sessionId: 'home',
        message,
        listChildren: async () => {
          throw new Error('Host unavailable')
        }
      }).then((note) => JSON.parse(note!.split('\n')[1]))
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
