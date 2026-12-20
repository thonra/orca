import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { useBotGroups } from '@/lib/bot-group-list'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { findBotGroupRoom } from '../../../../shared/bots/bot-group'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export function useBotGroupRoomPlace(
  roomId: string,
  worktreeId: string,
  executionHostId?: ExecutionHostId
) {
  const groups = useBotGroups()
  const roomHostId = useAppStoreFields(
    [
      'worktreesByRepo',
      'folderWorkspaces',
      'detectedWorktreesByRepo',
      'floatingWorkspacePath',
      'repos',
      'projectGroups'
    ],
    (state) => executionHostId ?? findKnownWorktreeById(state, worktreeId)?.hostId
  )
  return findBotGroupRoom(
    groups.filter(
      (group) =>
        group.hostId === roomHostId && folderWorkspaceKey(group.folderWorkspaceId) === worktreeId
    ),
    roomId
  )
}
