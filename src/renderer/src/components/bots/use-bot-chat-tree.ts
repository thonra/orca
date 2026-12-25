import { useCallback, useMemo, useRef, useState } from 'react'
import { useShallow } from '@/store/shallow'
import { useAppStore } from '@/store'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { AppState } from '@/store/types'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import {
  botOwnChatTree,
  orderBotChats,
  type BotChatTreeRead,
  type BotChatTreeWorker,
  type BotTaskFolderWorker
} from '../../../../shared/bots/bot-chat-tree'
import { botChatTreeCursor, mergeShownFinished } from '../../../../shared/bots/bot-chat-tree-model'
import { useBotHostRead, type BotHostReadState } from './use-bot-host-read'
import { useBotHostReadState } from './use-bot-host-read-state'
import { useBotChatChanges, type BotChatChanges } from './use-bot-chat-changes'
import { sharedBotHostOf } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { withViewerChatTabs } from '../../../../shared/bots/bot-sidebar-chat-groups'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { chatTreeRead } from './bot-chat-tree-read'

export type BotChatTree = BotChatTreeRead & {
  /** Reads the chat's next 8 finished workers onto its list. */
  loadMore: (chatId: string, scope?: 'task-folder') => void
  /** Whether the chats have been read. */
  state: BotHostReadState
  /** The chats are the last good read after a refresh failed. */
  refreshFailed: boolean
  /** A read landed since this surface opened: the chats aren't only the kept ones. */
  landed: boolean
  /** Pending host changes can hold a sidebar fold even if the next read is identical. */
  changes: BotChatChanges | null
  retry: () => void
}

/** Finished workers shown past the host's newest, by chat; kept per surface, so each steps on its own. */
type LoadedPages<T> = { botKey: string; byChat: Record<string, T[]> }

const NO_WORKSPACES: Record<string, string> = {}
const NO_PAGES = {}

function createTurnAcksSelector(turnPanes: readonly string[]) {
  let values: number[] = []
  return ({ acknowledgedAgentsByPaneKey: marks }: AppState) => {
    for (let i = 0; i < turnPanes.length; i++) {
      if (!Object.is(values[i], marks[turnPanes[i]] ?? 0)) {
        values = turnPanes.map((paneKey) => marks[paneKey] ?? 0)
        break
      }
    }
    return values
  }
}

/** The bot's chats with their workers, from its host (a paired server's too); empty until read.
 *  Pass null to read nothing, for a surface that shows no chats (a folded bot, say). */
const NO_TABS: string[] = []

export function useBotChatTree(bot: Bot | null): BotChatTree {
  const read = useBotHostRead(chatTreeRead, bot)
  const { state, refreshFailed, landed, retry } = useBotHostReadState(chatTreeRead, bot)
  const changes = useBotChatChanges(bot, chatTreeRead)
  // Only this bot's finished turns' acks, so focusing a pane elsewhere doesn't re-render it.
  const turnPanes = useMemo(
    () => (read?.chats ?? []).flatMap((chat) => (chat.turnDone ? [chat.turnDone.paneKey] : [])),
    [read]
  )
  const selectAcks = useMemo(() => createTurnAcksSelector(turnPanes), [turnPanes])
  const acks = useAppStore(selectAcks)
  // A shared agent's host lists its owner's tabs; this window's own say which of this account's
  // chats have one.
  const sharedHome =
    bot && sharedBotHostOf(bot.hostId) ? folderWorkspaceKey(bot.folderWorkspaceId) : null
  const localTabs = useAppStoreFields(
    ['unifiedTabsByWorktree'],
    useShallow((s) =>
      sharedHome
        ? (s.unifiedTabsByWorktree[sharedHome] ?? []).flatMap((tab) =>
            tab.contentType === 'agent-session' && tab.entityId ? [tab.entityId] : []
          )
        : NO_TABS
    )
  )
  const botKey = bot ? botRefKey(bot) : ''
  const [pages, setPages] = useState<LoadedPages<BotChatTreeWorker>>({ botKey, byChat: {} })
  const [taskPages, setTaskPages] = useState<LoadedPages<BotTaskFolderWorker>>({
    botKey,
    byChat: {}
  })
  const byChat = pages.botKey === botKey ? pages.byChat : NO_PAGES
  const taskByChat = taskPages.botKey === botKey ? taskPages.byChat : NO_PAGES

  const chats = useMemo(() => {
    const ackOf = new Map(turnPanes.map((paneKey, index) => [paneKey, acks[index] ?? 0]))
    const entries = sharedHome
      ? withViewerChatTabs(read?.chats ?? [], new Set(localTabs))
      : (read?.chats ?? [])
    const runningKeys = Object.keys(byChat).length
      ? new Set(entries.flatMap((chat) => chat.running.map((worker) => worker.key)))
      : undefined
    const taskKnownKeys = Object.keys(taskByChat).length
      ? new Set(
          entries.flatMap((chat) => {
            const workers = chat.taskFolderWorkers
            return workers
              ? [...workers.running, ...workers.finished].map((worker) => worker.key)
              : []
          })
        )
      : undefined
    return orderBotChats(
      entries.map((chat) => {
        const loaded = byChat[chat.chatId]
        const { turnDone, taskFolderWorkers } = chat
        const loadedTasks = taskByChat[chat.chatId]
        return {
          ...chat,
          // The host can't see this client's acks, so unread is read against them here.
          unread: turnDone ? (ackOf.get(turnDone.paneKey) ?? 0) < turnDone.at : chat.unread,
          ...(loaded
            ? {
                finished: mergeShownFinished(chat.finished, loaded, runningKeys)
              }
            : {}),
          ...(taskFolderWorkers && loadedTasks
            ? {
                taskFolderWorkers: {
                  ...taskFolderWorkers,
                  finished: mergeShownFinished(
                    taskFolderWorkers.finished,
                    loadedTasks,
                    taskKnownKeys
                  )
                }
              }
            : {})
        }
      })
    )
  }, [read, byChat, taskByChat, turnPanes, acks, sharedHome, localTabs])
  const loading = useRef(new Set<string>())

  const hostId = bot?.hostId ?? null
  const botId = bot?.id ?? null
  const loadMore = useCallback(
    (chatId: string, scope?: 'task-folder') => {
      const taskFolder = scope === 'task-folder'
      const loadKey = `${botKey}\u0000${chatId}\u0000${scope ?? ''}`
      if (!hostId || !botId || loading.current.has(loadKey)) {
        return
      }
      const chat = chats.find((entry) => entry.chatId === chatId)
      const shown = chat?.finished ?? []
      const tasks = chat?.taskFolderWorkers?.finished ?? []
      const last = (taskFolder ? tasks : shown).at(-1)
      loading.current.add(loadKey)
      void callBotRpc<BotChatTreeRead>({ hostId }, 'bots.chatTree', {
        botId,
        chatId,
        ...(last ? { finishedAfter: botChatTreeCursor(last) } : {}),
        ...(taskFolder ? { taskFolder: true } : {})
      })
        .then(({ chats: [page] }) => {
          if (!page) {
            return
          }
          if (taskFolder) {
            const next = page.taskFolderWorkers?.finished
            if (next?.length) {
              setTaskPages((current) => {
                const base = current.botKey === botKey ? current.byChat : {}
                return { botKey, byChat: { ...base, [chatId]: [...tasks, ...next] } }
              })
            }
            return
          }
          setPages((current) => {
            const base = current.botKey === botKey ? current.byChat : {}
            // What was on screen stays, so a worker finishing between pages never drops one.
            return { botKey, byChat: { ...base, [chatId]: [...shown, ...page.finished] } }
          })
        })
        .catch((error: unknown) => console.error('Failed to read more of a bot chat:', error))
        .finally(() => loading.current.delete(loadKey))
    },
    [hostId, botId, botKey, chats]
  )

  return {
    chats,
    workspaceChats: read?.workspaceChats ?? NO_WORKSPACES,
    ...(read?.workspaceChatsByHost ? { workspaceChatsByHost: read.workspaceChatsByHost } : {}),
    ...(read?.workspaceTasks ? { workspaceTasks: read.workspaceTasks } : {}),
    loadMore,
    state,
    refreshFailed,
    landed,
    changes,
    retry
  }
}

/** The bot's chats as its own lists show them (Chats tab, sidebar, chat picker), group room sessions'
 *  workers under Home Chat (`botOwnChatTree`). What needs the owner reads `useBotChatTree`. */
export function useBotOwnChatTree(bot: Bot | null): BotChatTree {
  const tree = useBotChatTree(bot)
  const own = useMemo(
    () =>
      botOwnChatTree({
        chats: tree.chats,
        workspaceChats: tree.workspaceChats,
        workspaceChatsByHost: tree.workspaceChatsByHost
      }),
    [tree.chats, tree.workspaceChats, tree.workspaceChatsByHost]
  )
  return own.chats === tree.chats ? tree : { ...tree, ...own }
}

export const readBotChats = (bot: Bot) => chatTreeRead.snapshot(botRefKey(bot))?.chats ?? []
