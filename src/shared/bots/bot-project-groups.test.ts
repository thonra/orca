import { describe, expect, it } from 'vitest'
import {
  DEFAULT_BOT_PROJECT_GROUPS,
  normalizeBotProjectGroups,
  pruneBotProjectGroups,
  updateBotProjectGroupAssignment
} from './bot-project-groups'

describe('saved Bot project group preferences', () => {
  it('keeps an unavailable host’s assignment when a same-id group is removed on another host', () => {
    expect(normalizeBotProjectGroups(undefined)).toEqual({ filter: 'all', assignments: {} })

    const local = { id: 'ops', hostId: 'local' }
    const remote = { id: 'ops', hostId: 'runtime:remote' }
    const saved = normalizeBotProjectGroups(
      JSON.parse(
        JSON.stringify({
          filter: local,
          assignments: { 'local\0a': local, 'local\0b': remote, damaged: { id: 'ops' } }
        })
      )
    )
    const pruned = pruneBotProjectGroups(
      saved,
      ({ hostId, id }) => hostId === 'local' && id === 'ops'
    )

    expect(pruned).toEqual({ filter: 'all', assignments: { 'local\0b': remote } })
  })

  it('round-trips an explicit Default separately from an uninitialized placement', () => {
    const bot = { hostId: 'local', id: 'member' } as const
    const other = { hostId: 'local', id: 'peer' } as const
    const group = { hostId: 'local', id: 'target' } as const
    const placed = updateBotProjectGroupAssignment(DEFAULT_BOT_PROJECT_GROUPS, other, group)
    const cleared = updateBotProjectGroupAssignment(placed, bot, null, true)
    const reopened = normalizeBotProjectGroups(JSON.parse(JSON.stringify(cleared)))
    expect(reopened).toEqual({
      filter: 'all',
      assignments: { 'local\0peer': group },
      explicitDefaultAssignments: ['local\0member']
    })
    expect(pruneBotProjectGroups(reopened, () => true)).toEqual({
      filter: 'all',
      assignments: {},
      explicitDefaultAssignments: ['local\0member']
    })
    expect(updateBotProjectGroupAssignment(reopened, bot, group, true)).toEqual({
      filter: 'all',
      assignments: { 'local\0peer': group, 'local\0member': group }
    })
  })
})
