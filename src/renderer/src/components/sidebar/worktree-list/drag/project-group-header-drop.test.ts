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
