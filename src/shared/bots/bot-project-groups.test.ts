import { describe, expect, it } from 'vitest'
import { normalizeBotProjectGroups, pruneBotProjectGroups } from './bot-project-groups'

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
})
