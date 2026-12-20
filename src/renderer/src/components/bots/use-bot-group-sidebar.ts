import { useAppStoreKey, useAppStoreFields } from '@/store/use-app-store-keys'
import { useMemo, useState } from 'react'
import { selectActiveBotGroupRoomId } from '@/lib/bot-group-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import { findBotGroupRoom, type BotGroup } from '../../../../shared/bots/bot-group'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'

export function useBotGroupSidebar(bots: readonly Bot[], groups: readonly BotGroup[]) {
  const botsByRef = useMemo(() => new Map(bots.map((bot) => [botRefKey(bot), bot])), [bots])
  const activeHostId = useAppStoreKey('activeWorkspaceExecutionHostId', (value) => value ?? null)
  const activeRoomId = useAppStoreFields(
    [
      'activeView',
      'activeWorkspaceKey',
      'activeWorktreeId',
      'activeGroupIdByWorktree',
      'groupsByWorktree',
      'unifiedTabsByWorktree'
    ],
    selectActiveBotGroupRoomId
  )
  const activeGroup = activeRoomId
    ? findBotGroupRoom(
        activeHostId ? groups.filter((group) => group.hostId === activeHostId) : groups,
        activeRoomId
      )?.group
    : undefined
  // Keep folds above virtual rows so scrolling and filtering preserve them.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set())
  const toggleGroup = (key: string): void => {
    setOpenGroups((current) => {
      const next = new Set(current)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }
  return {
    activeHostId,
    activeGroupKey: activeGroup ? botSidebarEntryKey(activeGroup) : null,
    botsByRef,
    openGroups,
    toggleGroup
  }
}
