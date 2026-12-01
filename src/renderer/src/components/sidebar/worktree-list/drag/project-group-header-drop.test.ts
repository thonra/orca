import { expect, it } from 'vitest'
import { getProjectGroupTabOrderUpdatesForSidebarDrop } from './project-group-header-drop'

it('writes visible moves into their saved slots across hidden rows', () => {
  const completeOrder = ['first', 'hidden-bot', 'last', 'hidden-room']
  const projectGroupById = new Map(
    completeOrder.map((id, tabOrder) => [id, { parentGroupId: null, tabOrder }])
  )

  expect(
    getProjectGroupTabOrderUpdatesForSidebarDrop({
      sidebarProjectGroupHeaderIds: ['first', 'last'],
      completeOrder,
      draggedGroupId: 'last',
      sidebarDropIndex: 0,
      projectGroupById
    })
  ).toEqual([
    { groupId: 'last', tabOrder: 0 },
    { groupId: 'first', tabOrder: 2 }
  ])
})

it('preserves the sparse ranks of hidden rows when two live bots switch slots', () => {
  const projectGroupById = new Map(
    Object.entries({ A: 0, X: 5, B: 10, Y: 11, D: 20 }).map(([id, tabOrder]) => [
      id,
      { parentGroupId: null, tabOrder, canWriteTabOrder: () => id !== 'X' && id !== 'Y' }
    ])
  )

  expect(
    getProjectGroupTabOrderUpdatesForSidebarDrop({
      sidebarProjectGroupHeaderIds: ['A', 'B'],
      completeOrder: ['A', 'X', 'B', 'Y', 'D'],
      draggedGroupId: 'B',
      sidebarDropIndex: 0,
      projectGroupById
    })
  ).toEqual([
    { groupId: 'B', tabOrder: 0 },
    { groupId: 'A', tabOrder: 10 }
  ])
})

it('normalizes affected tied ranks only when the whole reorder can be written', () => {
  let pairedHostLive = false
  const projectGroupById = new Map(
    Object.entries({ X: -1, A: 8, B: 8, Y: 11, D: 20 }).map(([id, tabOrder]) => [
      id,
      {
        parentGroupId: null,
        tabOrder,
        canWriteTabOrder: () => pairedHostLive || (id !== 'X' && id !== 'Y')
      }
    ])
  )
  const drop = {
    sidebarProjectGroupHeaderIds: ['A', 'B'],
    completeOrder: ['X', 'A', 'B', 'Y', 'D'],
    draggedGroupId: 'B',
    sidebarDropIndex: 0,
    projectGroupById
  }

  expect(getProjectGroupTabOrderUpdatesForSidebarDrop(drop)).toEqual([])
  pairedHostLive = true
  expect(getProjectGroupTabOrderUpdatesForSidebarDrop(drop)).toEqual([
    { groupId: 'X', tabOrder: 0 },
    { groupId: 'B', tabOrder: 1 },
    { groupId: 'A', tabOrder: 2 },
    { groupId: 'Y', tabOrder: 3 },
    { groupId: 'D', tabOrder: 4 }
  ])
})
