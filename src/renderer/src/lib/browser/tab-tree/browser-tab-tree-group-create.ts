import { useAppStore } from '@/store/index'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreeGroup,
  type BrowserTabTreePinTarget
} from './browser-tab-tree-model'
import { useBrowserTabTreeStore } from './browser-tab-tree-preferences'
import { readActiveBrowserTabTreeContext, workspacePinTarget } from './browser-tab-tree-projection'

export function createBrowserTabTreeGroup(title: string): boolean {
  const state = useAppStore.getState()
  const owner = state.activeWorktreeId
    ? state.getKnownWorktreeById(
        state.activeWorktreeId,
        state.activeWorkspaceExecutionHostId ?? undefined
      )
    : undefined
  return owner ? createBrowserTabTreeGroupForOwner(title, workspacePinTarget(owner)) : false
}

export function createBrowserTabTreeGroupForOwner(
  title: string,
  target: BrowserTabTreePinTarget,
  pageIds: readonly string[] = []
): boolean {
  const { nodes, family } = readActiveBrowserTabTreeContext()
  const owner = family.find((workspace) =>
    sameBrowserTabTreeOwner(workspacePinTarget(workspace), target)
  )
  const name = title.trim()
  const positions = useBrowserTabTreeStore.getState().positions
  if (
    !owner ||
    owner.isArchived ||
    !name ||
    pageIds.some((id) => {
      const node = nodes.find((entry) => entry.kind !== 'group' && entry.pageId === id)
      const position = positions[id]
      return (
        !node ||
        !sameBrowserTabTreeOwner(node, target) ||
        node.children.length > 0 ||
        Boolean(position?.parentId ?? position?.parentPageId)
      )
    })
  ) {
    return false
  }
  const groupId = `group:${createBrowserUuid()}`
  const group: BrowserTabTreeGroup = {
    kind: 'group',
    groupId,
    title: name,
    ...workspacePinTarget(owner),
    workspaceName: owner.displayName
  }
  useBrowserTabTreeStore.setState((current) => ({
    groupsById: { ...current.groupsById, [groupId]: group },
    positions: {
      ...current.positions,
      ...Object.fromEntries(pageIds.map((id, order) => [id, { parentId: groupId, order }]))
    }
  }))
  return true
}
