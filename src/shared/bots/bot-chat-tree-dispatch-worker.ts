import type { ExecutionHostId } from '../execution-host/execution-host'
import {
  sessionWorkerAgentState,
  sessionWorkerIsRunning,
  sessionWorkerNeverStarted,
  sessionWorkerRestsOnAsk,
  type OrchestrationSessionWorker
} from '../orchestration-session-workers'
import { toRuntimeExecutionHostId } from '../execution-host/execution-host'
import { clipActivityTitle } from './bot-activity-recorded-workers'
import type { BotChatTreeWorker } from './bot-chat-tree'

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
  /** When it started, settled or not. */
  startedAt?: number
  /** Settled with no completion time on record (an early failure writer left it out): `at` is then
   *  when it was created, which orders it but dates nothing. */
  undated?: true
  worktreeId: string | null
  /** Its Task's title, for search; absent when the host read none. */
  title?: string
  /** The paired server that runs it as its own; this host keeps no worker record for it. */
  serverEnvironmentId?: string
  /** The paired host running a federated dispatch whose worker record lives here. */
  hostEnvironmentId?: string
  /** The agent that server named for it. */
  agent?: string
  /** The chat session its worker runs in, when one does. */
  workerSessionId?: string
  /** The pane its worker runs in: all that names a terminal worker. */
  workerPaneKey?: string
  reassigned?: true
}
/** A Dispatch under the chat it shows in. */
export type BotChatTreePlaced = {
  dispatch: BotChatTreeDispatch
  chatId: string
  note?: BotChatTreeWorker['note']
}
