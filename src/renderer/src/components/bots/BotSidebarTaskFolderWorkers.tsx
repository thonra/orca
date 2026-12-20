import { useAppStoreFields } from '@/store/use-app-store-keys'
import { selectWorkspaceByHostTarget } from '@/store/workspaces/selection/workspace-host-target'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { getActivityThreadWorkspaceTitle } from '@/lib/workspace/activity/activity-thread-display'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../shared/bot-types'
import {
  CHAT_TREE_CAPS,
  type BotTaskFolderWorker,
  type BotTaskFolderWorkers
} from '../../../../shared/bots/bot-chat-tree'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { shownRowCount } from '../../../../shared/list-overflow'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import {
  composeWorktreeHostIdentity,
  hostWorktreeTarget
} from '../../../../shared/worktree/host-qualified-identity'
import { BotChatTreeWorkerRow } from './BotChatTreeWorkerRow'

function taskFolderHost(bot: Bot, { taskWorkspace }: BotTaskFolderWorker): ExecutionHostId {
  return taskWorkspace.hostId === 'local' ? bot.hostId : taskWorkspace.hostId
}

export function sidebarTaskFolderWorkers(
  bot: Bot,
  workers: BotTaskFolderWorkers | undefined,
  home: ReadonlySet<string>
) {
  if (!workers) {
    return undefined
  }
  const outsideHome = (worker: BotTaskFolderWorker): boolean =>
    !home.has(
      composeWorktreeHostIdentity(taskFolderHost(bot, worker), worker.taskWorkspace.worktreeId)
    )
  const running = workers.running.filter(outsideHome)
  const finished = workers.finished.filter(outsideHome)
  const unloaded = Math.max(0, workers.finishedTotal - workers.finished.length)
  return running.length || finished.length || unloaded ? { running, finished, unloaded } : undefined
}

export type SidebarTaskFolderWorkers = ReturnType<typeof sidebarTaskFolderWorkers>

export function sidebarTaskFolderShown(
  steps: number,
  workers: NonNullable<SidebarTaskFolderWorkers>
): number {
  return shownRowCount(
    workers.finished.length + workers.unloaded,
    CHAT_TREE_CAPS.finishedShown + steps * CHAT_TREE_CAPS.step
  )
}

export function BotSidebarTaskFolderWorker({
  bot,
  worker,
  chat
}: {
  bot: Bot
  worker: BotTaskFolderWorker
  chat: string
}): React.JSX.Element {
  const t = useTranslate()
  const { worktreeId, name } = worker.taskWorkspace
  const hostId = taskFolderHost(bot, worker)
  const workspace = useAppStoreFields(
    ['worktreesByRepo', 'folderWorkspaces', 'repos', 'projectGroups'],
    (state) => {
      const scope = parseWorkspaceKey(worktreeId)
      if (scope?.type === 'folder') {
        return selectFolderWorkspaceOnHost(state, scope.folderWorkspaceId, hostId)?.name ?? null
      }
      const worktree = selectWorkspaceByHostTarget(
        state,
        hostWorktreeTarget({ id: worktreeId, hostId })
      )
      return worktree ? getActivityThreadWorkspaceTitle(worktree) : null
    }
  )
  return (
    <BotChatTreeWorkerRow
      bot={bot}
      worker={worker}
      chat={chat}
      sidebarWorkspace={workspace || name || t('bots.activity.workspace', 'Workspace')}
    />
  )
}
