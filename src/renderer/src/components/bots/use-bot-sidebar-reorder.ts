import { useCallback, useMemo, type RefObject } from 'react'
import { toast } from 'sonner'
import { updateBot } from '@/lib/bot-catalog'
import { readBotHostState } from '@/lib/bot-catalog-snapshot'
import { callBotRpc } from '@/lib/bot-hosts'
import { useFloatingProjectGroupHeaderDrag } from '@/components/sidebar/worktree-list/drag/use-floating-project-group-header-drag'
import {
  ROOT_PROJECT_GROUP_HEADER_BUCKET,
  type ProjectGroupHeaderDragItem
} from '@/components/sidebar/worktree-list/drag/project-group-header-drop'
import type { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'
import { botErrorMessage } from './bot-presentation'

type Entries = ReturnType<typeof getHostKeyedBotSidebarEntries>

export function useBotSidebarReorder(
  entries: readonly Entries[number][],
  savedEntries: readonly Entries[number][],
  listRef: RefObject<HTMLDivElement | null>
) {
  // Bots reorder through the project-group header drag: one root bucket, each bot's order saved on its host.
  const botIdsByBucket = useMemo(
    () => new Map([[ROOT_PROJECT_GROUP_HEADER_BUCKET, entries.map(({ id }) => id)]]),
    [entries]
  )
  const completeOrder = useMemo(() => savedEntries.map(({ id }) => id), [savedEntries])
  const dragItemById = useMemo(
    () =>
      new Map<string, ProjectGroupHeaderDragItem & { entry: (typeof savedEntries)[number] }>(
        savedEntries.map((entry) => {
          const owner = entry.kind === 'bot' ? entry.bot : entry.group
          return [
            entry.id,
            {
              parentGroupId: null,
              tabOrder: owner.sidebarOrder ?? -1,
              canWriteTabOrder: () => readBotHostState(owner.hostId) === 'live',
              entry
            }
          ]
        })
      ),
    [savedEntries]
  )
  const commitOrder = useCallback(
    (id: string, sidebarOrder: number) => {
      const entry = dragItemById.get(id)?.entry
      if (!entry) {
        return
      }
      const saved =
        entry.kind === 'group'
          ? callBotRpc(entry.group, 'bots.groups.reorder', {
              groupId: entry.group.id,
              sidebarOrder
            })
          : updateBot(entry.bot, { sidebarOrder })
      saved.catch((error: unknown) => toast.error(botErrorMessage(error)))
    },
    [dragItemById]
  )
  return useFloatingProjectGroupHeaderDrag({
    sidebarProjectGroupHeaderIdsByBucket: botIdsByBucket,
    completeOrder,
    projectGroupById: dragItemById,
    onCommitProjectGroupTabOrder: commitOrder,
    getScrollContainer: () => listRef.current
  })
}
