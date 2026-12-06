import { useBotGroups } from '@/lib/bot-group-list'
import { useAppStore } from '@/store'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { findBotGroupRoom } from '../../../../shared/bots/bot-group'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export function useBotGroupRoomPlace(
  roomId: string,
  worktreeId: string,
  executionHostId?: ExecutionHostId
) {
  const groups = useBotGroups()
  const roomHostId = useAppStore(
    (state) => executionHostId ?? state.getKnownWorktreeById(worktreeId)?.hostId
  )
  return findBotGroupRoom(
    groups.filter(
      (group) =>
        group.hostId === roomHostId && folderWorkspaceKey(group.folderWorkspaceId) === worktreeId
    ),
    roomId
  )
}
