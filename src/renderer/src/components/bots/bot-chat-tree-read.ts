import { BOT_WORK_KINDS } from '../../../../shared/bots/bot-change-scope'
import {
  CHAT_TREE_CAPS,
  type BotChatTreeRead,
  type BotChatTreeWorker
} from '../../../../shared/bots/bot-chat-tree'
import { shownRowCount } from '../../../../shared/list-overflow'
import { ellipsizeCodeUnits } from '../../../../shared/text/surrogate-safe-text-slice'
import { copyUtf16SuffixToOwnedString } from '../../../../shared/text/owned-utf16-suffix'
import { createBotHostRead } from './use-bot-host-read'
import { watchChatTreeRead } from './use-bot-chat-changes'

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
    watchWholeRead: watchChatTreeRead,
    compactForKeep: compactChatTreeForKeep,
    compactKeepLimit: KEPT_COMPACT_CHAT_TREES
  }
)
