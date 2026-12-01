import { measureSidebarHeaderDragRect } from './sidebar-header-drag-geometry'
import {
  computeWorktreeSidebarHeaderDropPreview,
  type WorktreeSidebarHeaderDropPreview
} from './worktree-sidebar-header-drop-preview'
import type { Row } from '../../../../../../shared/sidebar-list/row-types'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'

export type ProjectGroupHeaderDragBucketKey = string

export type ProjectGroupHeaderDragRect = {
  groupId: string
  bucketKey: ProjectGroupHeaderDragBucketKey
  // Index among sibling Project Group headers in the row model, not mounted DOM.
  headerIndex: number
  top: number
  bottom: number
  sectionBottom?: number
}

export type ProjectGroupHeaderDropPreview = WorktreeSidebarHeaderDropPreview

/** What the drag reads of a header. The Bots section's rows reuse it. */
export type ProjectGroupHeaderDragItem = Pick<ProjectGroup, 'parentGroupId' | 'tabOrder'> & {
  canWriteTabOrder?: () => boolean
}

export type ProjectGroupTabOrderUpdate = {
  groupId: string
  tabOrder: number
}

export const ROOT_PROJECT_GROUP_HEADER_BUCKET = 'root'

type SidebarProjectGroupHeader = ProjectGroup | { id: null } | undefined

function isConcreteProjectGroup(
  projectGroup: SidebarProjectGroupHeader
): projectGroup is ProjectGroup {
  return typeof projectGroup?.id === 'string'
}

export function getProjectGroupHeaderDragBucketKey(
  group: Pick<ProjectGroup, 'parentGroupId'>,
  projectGroupById?: ReadonlyMap<string, ProjectGroupHeaderDragItem>
): ProjectGroupHeaderDragBucketKey {
  const parentGroupId = group.parentGroupId ?? null
  if (!parentGroupId) {
    return ROOT_PROJECT_GROUP_HEADER_BUCKET
  }
  if (projectGroupById && !projectGroupById.has(parentGroupId)) {
    return ROOT_PROJECT_GROUP_HEADER_BUCKET
  }
  return `parent:${parentGroupId}`
}

export function getSidebarOrderedProjectGroupHeaderIdsByBucket(
  rows: readonly Row[],
  projectGroupById?: ReadonlyMap<string, ProjectGroup>
): Map<ProjectGroupHeaderDragBucketKey, string[]> {
  const buckets = new Map<ProjectGroupHeaderDragBucketKey, string[]>()
  for (const row of rows) {
    if (
      row.type !== 'header' ||
      row.repo ||
      row.repeated ||
      !isConcreteProjectGroup(row.projectGroup)
    ) {
      continue
    }
    const bucketKey = getProjectGroupHeaderDragBucketKey(row.projectGroup, projectGroupById)
    const list = buckets.get(bucketKey) ?? []
    list.push(row.projectGroup.id)
    buckets.set(bucketKey, list)
  }
  return buckets
}

export function mapSidebarProjectGroupDropIndexToSiblingInsertIndex(args: {
  sidebarDropIndex: number
  sourceIndex: number
  siblingCount: number
}): number {
  // Convert the row-model insertion slot to the sibling list with the dragged header removed.
  const adjustedDropIndex =
    args.sourceIndex >= 0 && args.sidebarDropIndex > args.sourceIndex
      ? args.sidebarDropIndex - 1
      : args.sidebarDropIndex
  return Math.max(0, Math.min(args.siblingCount, adjustedDropIndex))
}

export function getProjectGroupTabOrderUpdatesForSidebarDrop(args: {
  sidebarProjectGroupHeaderIds: readonly string[]
  completeOrder?: readonly string[]
  draggedGroupId: string
  sidebarDropIndex: number
  projectGroupById: ReadonlyMap<string, ProjectGroupHeaderDragItem>
}): ProjectGroupTabOrderUpdate[] {
  const sourceIndex = args.sidebarProjectGroupHeaderIds.indexOf(args.draggedGroupId)
  if (sourceIndex === -1) {
    return []
  }
  const siblingIds = args.sidebarProjectGroupHeaderIds.filter(
    (groupId) => groupId !== args.draggedGroupId
  )
  const siblingDropIndex = mapSidebarProjectGroupDropIndexToSiblingInsertIndex({
    sidebarDropIndex: args.sidebarDropIndex,
    sourceIndex,
    siblingCount: siblingIds.length
  })
  const sourceIndexInSiblings = Math.min(sourceIndex, siblingIds.length)
  if (siblingDropIndex === sourceIndexInSiblings) {
    return []
  }

  const orderedIds = siblingIds.slice()
  orderedIds.splice(siblingDropIndex, 0, args.draggedGroupId)

  let order = orderedIds
  let slotRanks: readonly (number | undefined)[] | undefined
  const { completeOrder, projectGroupById } = args
  if (completeOrder) {
    const visible = new Set(args.sidebarProjectGroupHeaderIds)
    const current = completeOrder.filter((id) => visible.has(id))
    if (
      current.length !== visible.size ||
      current.some((id, index) => id !== args.sidebarProjectGroupHeaderIds[index])
    ) {
      return []
    }
    // Fill the visible slots in their new order; hidden rows keep their global positions.
    let next = 0
    order = completeOrder.map((id) => (visible.has(id) ? orderedIds[next++]! : id))
    const savedRanks = completeOrder.map((id) => projectGroupById.get(id)?.tabOrder)
    if (savedRanks.includes(undefined)) {
      return []
    }
    // A changed slot must have a writable, distinct rank. Unchanged legacy slots can stay as-is.
    if (
      savedRanks.every(
        (rank, index) =>
          order[index] === completeOrder[index] ||
          (rank !== undefined &&
            rank >= 0 &&
            Number.isSafeInteger(rank) &&
            rank !== savedRanks[index - 1] &&
            rank !== savedRanks[index + 1])
      )
    ) {
      slotRanks = savedRanks
    }
  }

  const updates: ProjectGroupTabOrderUpdate[] = []
  for (const [index, groupId] of order.entries()) {
    const group = projectGroupById.get(groupId)
    if (!group) {
      continue
    }
    const tabOrder = slotRanks?.[index] ?? index
    if (group.tabOrder !== tabOrder) {
      // A partially written drop can change the positions of rows that did not move.
      if (group.canWriteTabOrder?.() === false) {
        return []
      }
      updates.push({ groupId, tabOrder })
    }
  }
  return updates
}

export function measureProjectGroupHeaderDragRects(
  container: HTMLElement,
  bucketKey?: ProjectGroupHeaderDragBucketKey
): ProjectGroupHeaderDragRect[] {
  const containerRect = container.getBoundingClientRect()
  const rects: ProjectGroupHeaderDragRect[] = []
  container.querySelectorAll<HTMLElement>('[data-project-group-header-id]').forEach((element) => {
    const groupId = element.getAttribute('data-project-group-header-id')
    const elementBucketKey = element.getAttribute('data-project-group-header-bucket')
    const rawHeaderIndex = element.getAttribute('data-project-group-header-index')
    const headerIndex = rawHeaderIndex === null ? Number.NaN : Number(rawHeaderIndex)
    if (!groupId || !elementBucketKey || !Number.isFinite(headerIndex)) {
      return
    }
    if (bucketKey !== undefined && elementBucketKey !== bucketKey) {
      return
    }
    rects.push({
      groupId,
      bucketKey: elementBucketKey,
      headerIndex,
      ...measureSidebarHeaderDragRect(
        element,
        container,
        containerRect,
        'data-project-group-header-section-end'
      )
    })
  })
  rects.sort((left, right) => left.top - right.top)
  return rects
}

export function computeProjectGroupHeaderDropPreview(args: {
  pointerY: number
  containerTop: number
  scrollTop: number
  rects: readonly ProjectGroupHeaderDragRect[]
  sidebarProjectGroupHeaderIds: readonly string[]
  contentBottom?: number
}): ProjectGroupHeaderDropPreview | null {
  const { rects, sidebarProjectGroupHeaderIds } = args
  return computeWorktreeSidebarHeaderDropPreview({
    pointerY: args.pointerY,
    containerTop: args.containerTop,
    scrollTop: args.scrollTop,
    rects,
    headerCount: sidebarProjectGroupHeaderIds.length,
    getId: (rect) => rect.groupId,
    contentBottom: args.contentBottom
  })
}
