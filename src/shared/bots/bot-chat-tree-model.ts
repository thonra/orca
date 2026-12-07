// Places a bot's workers under the chats that started them, for `bots.chatTree`.
import {
  sessionWorkerAgentState,
  sessionWorkerIsRunning,
  sessionWorkerNeverStarted,
  sessionWorkerRestsOnAsk,
  type OrchestrationSessionWorker
} from '../orchestration-session-workers'
import { toRuntimeExecutionHostId } from '../execution-host/execution-host'
import { clipActivityTitle } from './bot-activity-recorded-workers'
import {
  botChatHomePlaceholders,
  idleHomeRow,
  ownerHomeRowId,
  NO_HOME_CHAT_ID,
  type BotChatHostChat,
  type BotChatHostFacts,
  type BotChatHostTree
} from './bot-chat-tree-homes'
import type { BotChatTreeChat, BotChatTreeWorker, BotTaskFolderWorker } from './bot-chat-tree'
import type { BotTaskFolderAttempt } from './bot-task-folder-worker-attempts'
import type { ExecutionHostId } from '../execution-host/execution-host'
import { botWorkspaceChats } from './bot-workspace-chats'
import { refsByChat, finishedSlice, type ChatRefs, type FinishedRef } from './bot-chat-tree-pages'

export { botChatTreeCursor, mergeShownFinished } from './bot-chat-tree-pages'

/** A chat's own facts, before its workers are placed. */
export type BotChatFacts = Omit<
  BotChatTreeChat,
  'running' | 'runningTotal' | 'finished' | 'finishedTotal' | 'failedTotal'
>

export {
  HOME_CHAT_TITLE,
  NO_HOME_CHAT_ID,
  placeBotChatDispatches,
  type BotChatHostChat,
  type BotChatHostFacts,
  type BotChatHostTree
} from './bot-chat-tree-homes'

/** One of the bot's Dispatches, with the root chat its creator chain leads to (null: none). */
export type BotChatTreeDispatch = {
  id: string
  chatId: string | null
  previousAttemptId?: string
  /** Worker authority's host, for following a retry to the same workspace copy. */
  attemptHostId?: ExecutionHostId
  settled: boolean
  failed: boolean
  /** Settled: when; else when it started. */
  at: number
  /** Settled with no completion time on record (an early failure writer left it out): `at` is then
   *  when it was created, which orders it but dates nothing. */
  undated?: true
  worktreeId: string | null
  /** Its Task's title, for search; absent when the host read none. */
  title?: string
  /** The paired server that runs it as its own; this host keeps no worker record for it. */
  serverEnvironmentId?: string
  /** The agent that server named for it. */
  agent?: string
  /** The chat session its worker runs in, when one does. */
  workerSessionId?: string
}

/** A row that is not a Dispatch of the bot's: a handed-over agent or a terminal-only automation run. */
export type BotChatTreeExtra = { worker: BotChatTreeWorker; settled: boolean; at: number }

/** Where a chat's finished list resumes: just past the last worker shown. */
export type BotChatTreeCursor = { at: number; key: string }

export type BotChatTreePage = { chatId: string; after?: BotChatTreeCursor; taskFolder?: boolean }

/** A Dispatch under the chat it shows in. */
export type BotChatTreePlaced = {
  dispatch: BotChatTreeDispatch
  chatId: string
  note?: BotChatTreeWorker['note']
}

/** The Dispatches whose worker records a read needs: the running ones, and the finished rows it shows. */
export function botChatTreeDispatchIds(
  chats: readonly BotChatFacts[],
  placed: readonly BotChatTreePlaced[],
  extras: readonly BotChatTreeExtra[],
  page?: BotChatTreePage,
  taskFolderAttempts?: ReadonlyMap<string, BotTaskFolderAttempt>
): string[] {
  const ids = new Set<string>()
  const home = ownerHomeRowId(chats)
  const add = (refs: ReadonlyMap<string, ChatRefs>): void => {
    for (const [chatId, chat] of refs) {
      // Every running record, even for one chat's page: one that reads ended moves to its chat's history.
      for (const entry of chat.running) {
        ids.add(entry.dispatch.id)
      }
      if (!page || page.chatId === chatId) {
        for (const ref of finishedSlice(chat.finished, page)) {
          if (ref.placed) {
            ids.add(ref.placed.dispatch.id)
          }
        }
      }
    }
  }
  if (!page?.taskFolder) {
    add(refsByChat(placed, extras, home))
  }
  if (taskFolderAttempts?.size && (!page || page.taskFolder)) {
    add(refsByChat(placed, [], home, undefined, taskFolderAttempts))
  }
  return [...ids]
}

function workerState(worker: OrchestrationSessionWorker): BotChatTreeWorker['state'] {
  if (!sessionWorkerIsRunning(worker)) {
    return worker.state === 'failed' ? 'failed' : 'done'
  }
  // Out of contact too: its open ask is the last thing it said, so it never reads as running.
  if (sessionWorkerRestsOnAsk(worker)) {
    return 'asking-bot'
  }
  // Never a spinner and a timer for a worker no host can see.
  if (worker.state === 'unverifiable') {
    return 'unreachable'
  }
  const state = sessionWorkerAgentState(worker)
  return state === 'blocked' || state === 'waiting' ? 'needs-you' : 'running'
}

/** A Dispatch's row; a record that could not be read still shows, so the totals stay true. */
export function botChatTreeDispatchWorker(
  { dispatch, note }: BotChatTreePlaced,
  worker: OrchestrationSessionWorker | undefined
): BotChatTreeWorker {
  const key = `worker:${dispatch.id}`
  if (!worker) {
    return {
      key,
      // Its Task's title, when the worker record could not be read.
      title: dispatch.title ? clipActivityTitle(dispatch.title) : '',
      state: dispatch.settled ? (dispatch.failed ? 'failed' : 'done') : 'running',
      startedAt: dispatch.at,
      ...(dispatch.settled ? { settledAt: dispatch.at } : {}),
      ...(dispatch.settled && dispatch.undated ? { settledUndated: true as const } : {}),
      ...(dispatch.worktreeId && !dispatch.serverEnvironmentId
        ? { placedWorktreeId: dispatch.worktreeId }
        : {}),
      ...(note ? { note } : {}),
      dispatchId: dispatch.id,
      // A paired server's own worker: its record there names its host and workspace.
      ...(dispatch.serverEnvironmentId
        ? {
            hostId: toRuntimeExecutionHostId(dispatch.serverEnvironmentId),
            host: 'remote' as const,
            ...(dispatch.worktreeId ? { worktreeId: dispatch.worktreeId } : {})
          }
        : {}),
      ...(dispatch.agent ? { agent: dispatch.agent } : {})
    }
  }
  const state = workerState(worker)
  return {
    key,
    title: clipActivityTitle(worker.title),
    state,
    ...(state === 'running' && worker.backgroundWait ? { waitsOnBackground: true as const } : {}),
    ...(state === 'running' && worker.activity === 'done' ? { idle: true as const } : {}),
    startedAt: worker.startedAt,
    // The list's own order and cursor read this time.
    ...(dispatch.settled ? { settledAt: dispatch.at } : {}),
    ...(dispatch.settled && dispatch.undated ? { settledUndated: true as const } : {}),
    ...(worker.worktreeId ? { worktreeId: worker.worktreeId } : {}),
    ...(worker.paneKey ? { paneKey: worker.paneKey } : {}),
    ...(note ? { note } : {}),
    dispatchId: worker.dispatchId,
    ...(worker.hostEnvironmentId
      ? { hostId: toRuntimeExecutionHostId(worker.hostEnvironmentId) }
      : {}),
    ...(worker.agent ? { agent: worker.agent } : {}),
    ...(worker.summary ? { summary: worker.summary } : {}),
    ...(sessionWorkerNeverStarted(worker) ? { neverStarted: true as const } : {}),
    host: worker.host
  }
}

const runningOrder = (a: BotChatTreeWorker, b: BotChatTreeWorker): number =>
  Number(b.state === 'needs-you') - Number(a.state === 'needs-you') || b.startedAt - a.startedAt

function failedCount(finished: readonly FinishedRef[]): number {
  return finished.filter((ref) =>
    ref.placed ? ref.placed.dispatch.failed : ref.extra?.worker.state === 'failed'
  ).length
}

/** The tree with every chat's running workers and the last finished ones (or one chat's next page). */
export function buildBotChatTree(input: {
  chats: readonly BotChatHostFacts[]
  placed: readonly BotChatTreePlaced[]
  /** The worker records read for `botChatTreeDispatchIds`. */
  workers: ReadonlyMap<string, OrchestrationSessionWorker>
  /** Every Dispatch, `placed`'s hidden ones too, for which chat each workspace sits under. */
  workspacePlaced?: readonly BotChatTreePlaced[]
  extras?: readonly BotChatTreeExtra[]
  /** Workspaces under the bot that no Dispatch places, such as ones moved in by hand. */
  homeWorkspaceIds?: readonly string[]
  page?: BotChatTreePage
  taskFolderAttempts?: ReadonlyMap<string, BotTaskFolderAttempt>
}): BotChatHostTree {
  const home = ownerHomeRowId(input.chats)
  const extras = input.extras ?? []
  const byChat = input.page?.taskFolder
    ? new Map<string, ChatRefs>()
    : refsByChat(input.placed, extras, home, input.workers)
  const attempts = input.taskFolderAttempts
  const taskFolderByChat =
    attempts?.size && (!input.page || input.page.taskFolder)
      ? refsByChat(input.placed, [], home, input.workers, attempts)
      : null
  const shortcut = (entry: BotChatTreePlaced): BotTaskFolderWorker[] => {
    const attempt = attempts?.get(entry.dispatch.id)
    return attempt
      ? [
          {
            ...botChatTreeDispatchWorker(entry, input.workers.get(entry.dispatch.id)),
            key: `task-folder:${attempt.originalDispatchId}`,
            taskWorkspace: attempt.workspace
          }
        ]
      : []
  }
  const listed = new Set(input.chats.map((chat) => chat.chatId))
  const facts = [
    ...(listed.has(home) ? [] : [{ ...idleHomeRow(NO_HOME_CHAT_ID), whoseHome: 'owner' as const }]),
    ...input.chats,
    ...botChatHomePlaceholders(
      input.placed.map((entry) => entry.chatId),
      listed
    )
  ]
  const chats = facts
    .filter((chat) => !input.page || chat.chatId === input.page.chatId)
    .map((chat): BotChatHostChat => {
      const refs = byChat.get(chat.chatId) ?? { running: [], runningExtras: [], finished: [] }
      const taskFolder = taskFolderByChat?.get(chat.chatId)
      const running = [
        ...refs.running.map((entry) =>
          botChatTreeDispatchWorker(entry, input.workers.get(entry.dispatch.id))
        ),
        ...refs.runningExtras
      ].sort(runningOrder)
      return {
        ...chat,
        running,
        runningTotal: running.length,
        finished: finishedSlice(refs.finished, input.page).map((ref) =>
          ref.placed
            ? botChatTreeDispatchWorker(ref.placed, input.workers.get(ref.placed.dispatch.id))
            : ref.extra!.worker
        ),
        finishedTotal: refs.finished.length,
        failedTotal: failedCount(refs.finished),
        ...(taskFolder
          ? {
              taskFolderWorkers: {
                running: taskFolder.running.flatMap(shortcut).sort(runningOrder),
                finished: finishedSlice(taskFolder.finished, input.page).flatMap((ref) =>
                  ref.placed ? shortcut(ref.placed) : []
                ),
                finishedTotal: taskFolder.finished.length
              }
            }
          : {})
      }
    })
  return {
    chats,
    workspaceChats: botWorkspaceChats(
      input.workspacePlaced ?? input.placed,
      extras,
      home,
      input.homeWorkspaceIds
    )
  }
}
