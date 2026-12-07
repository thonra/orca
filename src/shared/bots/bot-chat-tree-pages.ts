import {
  sessionWorkerIsRunning,
  type OrchestrationSessionWorker
} from '../orchestration-session-workers'
import { shownRowCount } from '../list-overflow'
import { CHAT_TREE_CAPS, type BotChatTreeWorker } from './bot-chat-tree'
import type {
  BotChatTreeCursor,
  BotChatTreeExtra,
  BotChatTreePage,
  BotChatTreePlaced
} from './bot-chat-tree-model'
import type { BotTaskFolderAttempt } from './bot-task-folder-worker-attempts'

/** A finished row before its record is read: a Dispatch, or an extra that needs none. */
export type FinishedRef = {
  key: string
  at: number
  placed?: BotChatTreePlaced
  extra?: BotChatTreeExtra
}

/** Newest first; the key breaks ties, so a cursor names one place in the list. */
function finishedOrder(a: FinishedRef, b: FinishedRef): number {
  return b.at - a.at || (a.key < b.key ? 1 : a.key > b.key ? -1 : 0)
}

/** A chat's finished list as a surface shows it: the host's newest plus the pages it read, each once,
 *  in list order. Rows read earlier stay, so one finishing between pages never opens a gap; one running
 *  again (its terminal turned up) shows only as running. */
export function mergeShownFinished<T extends BotChatTreeWorker>(
  newest: readonly T[],
  loaded: readonly T[],
  runningKeys?: ReadonlySet<string>
): T[] {
  const retained = runningKeys ? loaded.filter((worker) => !runningKeys.has(worker.key)) : loaded
  const byKey = new Map([...retained, ...newest].map((worker) => [worker.key, worker]))
  const order = (a: BotChatTreeWorker, b: BotChatTreeWorker): number =>
    finishedOrder({ ...botChatTreeCursor(a), key: a.key }, { ...botChatTreeCursor(b), key: b.key })
  return [...byKey.values()].sort(order)
}

/** A worker's place in its chat's finished list, for the next page's cursor. */
export function botChatTreeCursor(worker: BotChatTreeWorker): BotChatTreeCursor {
  return { at: worker.settledAt ?? worker.startedAt, key: worker.key }
}

export type ChatRefs = {
  running: BotChatTreePlaced[]
  runningExtras: BotChatTreeWorker[]
  finished: FinishedRef[]
}

/** With `workers`, an open Dispatch whose record reads ended (exited without reporting, or its terminal gone) is
 *  history, as Activity shows it: in its own chat, where it stays once settled, keyed by start as its cursor is. */
export function refsByChat(
  placed: readonly BotChatTreePlaced[],
  extras: readonly BotChatTreeExtra[],
  home: string,
  workers?: ReadonlyMap<string, OrchestrationSessionWorker>,
  taskFolderAttempts?: ReadonlyMap<string, BotTaskFolderAttempt>
): Map<string, ChatRefs> {
  const byChat = new Map<string, ChatRefs>()
  const refs = (chatId: string): ChatRefs => {
    let found = byChat.get(chatId)
    if (!found) {
      found = { running: [], runningExtras: [], finished: [] }
      byChat.set(chatId, found)
    }
    return found
  }
  for (const entry of placed) {
    const attempt = taskFolderAttempts?.get(entry.dispatch.id)
    if (taskFolderAttempts && !attempt) {
      continue
    }
    const key = attempt
      ? `task-folder:${attempt.originalDispatchId}`
      : `worker:${entry.dispatch.id}`
    const worker = entry.dispatch.settled ? undefined : workers?.get(entry.dispatch.id)
    if (worker && !sessionWorkerIsRunning(worker)) {
      // A closed chat's open worker waited under Home; ended, it goes back to its chat. Its outcome is the record's.
      const chatId = (entry.note === 'from-closed-chat' && entry.dispatch.chatId) || entry.chatId
      const dispatch = { ...entry.dispatch, failed: worker.state === 'failed' }
      refs(chatId).finished.push({ key, at: worker.startedAt, placed: { dispatch, chatId } })
      continue
    }
    const chat = refs(entry.chatId)
    if (entry.dispatch.settled) {
      chat.finished.push({
        key,
        at: entry.dispatch.at,
        placed: entry
      })
    } else {
      chat.running.push(entry)
    }
  }
  for (const extra of extras) {
    const chat = refs(home)
    if (extra.settled) {
      chat.finished.push({ key: extra.worker.key, at: extra.at, extra })
    } else {
      chat.runningExtras.push(extra.worker)
    }
  }
  for (const chat of byChat.values()) {
    chat.finished.sort(finishedOrder)
  }
  return byChat
}

export function finishedSlice(
  finished: readonly FinishedRef[],
  page?: BotChatTreePage
): FinishedRef[] {
  if (!page) {
    return finished.slice(0, shownRowCount(finished.length, CHAT_TREE_CAPS.finishedShown))
  }
  const { after } = page
  const start = after
    ? finished.findIndex((ref) => finishedOrder(ref, { key: after.key, at: after.at }) > 0)
    : 0
  return start < 0
    ? []
    : finished.slice(start, start + shownRowCount(finished.length - start, CHAT_TREE_CAPS.step))
}
