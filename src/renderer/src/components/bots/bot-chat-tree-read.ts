import { useCallback, useSyncExternalStore } from 'react'
import { BOT_WORK_KINDS } from '../../../../shared/bots/bot-change-scope'
import { botRefKey, type BotRef } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import {
  CHAT_TREE_CAPS,
  type BotChatTreeRead,
  type BotChatTreeWorker
} from '../../../../shared/bots/bot-chat-tree'
import { shownRowCount } from '../../../../shared/list-overflow'
import { ellipsizeCodeUnits } from '../../../../shared/text/surrogate-safe-text-slice'
import { copyUtf16SuffixToOwnedString } from '../../../../shared/text/owned-utf16-suffix'
import { createBotHostRead } from './use-bot-host-read'
import { onBotDocumentVisibilityChange } from './bot-visibility-listener'
import { onBotsChanged } from '@/lib/bots-changed-window-event'

/** Work changes come in bursts, so reads start at most this often. */
const CHAT_TREE_MIN_READ_GAP_MS = 1000
const KEPT_CHAT_TREES = 20
const KEPT_COMPACT_CHAT_TREES = 64
const COMPACT_WORKER_SUMMARY_MAX = 160
function compactChatTreeWorker(worker: BotChatTreeWorker): BotChatTreeWorker {
  if (!worker.summary || worker.summary.length <= COMPACT_WORKER_SUMMARY_MAX) {
    return worker
  }
  const summary = ellipsizeCodeUnits(worker.summary, COMPACT_WORKER_SUMMARY_MAX - 1)
  return { ...worker, summary: copyUtf16SuffixToOwnedString(summary, summary.length) }
}
function compactChatTreeForKeep(read: BotChatTreeRead): BotChatTreeRead {
  return {
    ...read,
    chats: read.chats.map((chat) => {
      const count = shownRowCount(chat.finishedTotal, CHAT_TREE_CAPS.finishedShown)
      const finished = chat.finished.slice(0, count).map(compactChatTreeWorker)
      return finished.length === chat.finished.length &&
        finished.every((worker, index) => worker === chat.finished[index])
        ? chat
        : { ...chat, finished }
    })
  }
}
// One read per bot for the panel and the sidebar alike; kept, so unfolding a bot again shows its chats at once.
export const chatTreeRead = createBotHostRead<BotChatTreeRead>(
  'bots.chatTree',
  (result: BotChatTreeRead) => result,
  'Failed to read bot chats:',
  BOT_WORK_KINDS,
  CHAT_TREE_MIN_READ_GAP_MS,
  KEPT_CHAT_TREES,
  {
    compactForKeep: compactChatTreeForKeep,
    compactKeepLimit: KEPT_COMPACT_CHAT_TREES
  }
)
type ChangeNotices = {
  unread: boolean
  /** Bumped by each notice, so only the newest notice's read clears `unread`. */
  latest: number
  /** A notice came while the window was hidden; its read is asked for once it shows. */
  missed: boolean
  /** A settle is waiting on a read. */
  settling: boolean
  listeners: Set<() => void>
  /** Asks again for a read covering the newest notice: when a reader attaches while one is unread. */
  settle: () => void
  stop: () => void
}
/** Per bot, shared by every surface reading its chats (sidebar, Chats panel), for as long as any does:
 *  set by each change notice, cleared only when a read that started after the newest notice lands. */
const changeNoticesByBot = new Map<string, ChangeNotices>()
function watchChangeNotices(bot: BotRef, key: string): ChangeNotices {
  const notices: ChangeNotices = {
    unread: false,
    latest: 0,
    missed: false,
    settling: false,
    listeners: new Set(),
    settle: () => {},
    stop: () => {}
  }
  const tell = (): void => notices.listeners.forEach((listener) => listener())
  // Unchanged answers notify no reader, so this waits on the read itself, not on the shown value. A read
  // that fails or never comes leaves `unread` set until a later covering read lands: the next notice's,
  // the window showing again, or a reader attaching (its own first read, shared, not an extra one).
  const settle = (): void => {
    const notice = notices.latest
    notices.settling = true
    void chatTreeRead.requestSettled(bot).then((settled) => {
      if (changeNoticesByBot.get(key) !== notices) {
        return
      }
      notices.settling = false
      if (settled.ok && notice === notices.latest) {
        notices.unread = false
        tell()
      }
    })
  }
  notices.settle = settle
  const onChanged = (): void => {
    notices.latest += 1
    if (!notices.unread) {
      notices.unread = true
      tell()
    }
    // A hidden window reads once it shows again, as the chat read itself does.
    if (document.visibilityState === 'visible') {
      settle()
    } else {
      notices.missed = true
    }
  }
  const onVisible = (): void => {
    if (
      (notices.missed || (notices.unread && !notices.settling)) &&
      document.visibilityState === 'visible'
    ) {
      notices.missed = false
      settle()
    }
  }
  const stopListening = onBotsChanged(onChanged, bot.hostId, {
    botId: bot.id,
    kinds: chatTreeRead.kinds
  })
  const stopVisibility = onBotDocumentVisibilityChange(onVisible)
  notices.stop = () => {
    stopListening()
    stopVisibility()
  }
  return notices
}
/** Whether the host said the bot's work changed and no read started since has landed. */
export function useChangeUnread(bot: Bot | null): boolean {
  const hostId = bot?.hostId ?? null
  const botId = bot?.id ?? null
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!hostId || !botId) {
        return () => {}
      }
      const ref = { hostId, id: botId }
      const key = botRefKey(ref)
      let notices = changeNoticesByBot.get(key)
      if (!notices) {
        notices = watchChangeNotices(ref, key)
        changeNoticesByBot.set(key, notices)
      }
      const watched = notices
      watched.listeners.add(listener)
      // A reader attaching starts its own read; an unread notice with no settle waiting rides on it.
      if (watched.unread && !watched.settling && document.visibilityState === 'visible') {
        watched.settle()
      }
      return () => {
        watched.listeners.delete(listener)
        if (watched.listeners.size === 0 && changeNoticesByBot.get(key) === watched) {
          watched.stop()
          changeNoticesByBot.delete(key)
        }
      }
    },
    [hostId, botId]
  )
  const getUnread = useCallback(
    () =>
      hostId && botId
        ? (changeNoticesByBot.get(botRefKey({ hostId, id: botId }))?.unread ?? false)
        : false,
    [hostId, botId]
  )
  return useSyncExternalStore(subscribe, getUnread, getUnread)
}
