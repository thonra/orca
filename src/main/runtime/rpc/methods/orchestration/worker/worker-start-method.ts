import { stopHelperAfterStart } from './worker-stop'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { notShared } from '../../../core'
import { defineOrchestrationMethod } from '../access/orchestration-method-access'
import { startFederatedWorker } from '../../../../orchestration/legacy-remote-home/federated-worker-start'
import { startLocalWorker } from './start/local-worker-start'
import type { WorkerFollowUp } from './follow-up/worker-follow-up-placement'
import { withWorkerStartNext } from '../receipt-next'
import {
  WorkerStartParams,
  WorkerTaskWorkspacePreviewParams
} from '../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { resolveWorkerStartReadinessTimeoutMs } from '../../../../../../shared/orchestration/orchestration-timing-budgets'
import { checkedWorkerOrigin, withCheckedWorkerOrigin } from '../../bots-items-worker-origin'
import { decideStartMode, noteTerminalFallbackOnItem } from './start/worker-chat-lineage'
import { withKeepOpenDefault } from './start/worker-keep-open-default'
import type { WorkerStartInput } from './start/worker-start-input'
import { withTerminalUsage } from './start/worker-start-terminal-usage'
import { snapshotCoordinatorChatPermission } from './start/worker-chat-permission'
import { prepareCodeWorkTip } from './start/worker-code-work-tip'
import { prepareWorkerQuestionLink } from './start/worker-question-link'
import { dispatchBotTaskWorkspace, previewBotTaskWorkspace } from './bot-task-workspace-routing'
import { BOT_TASK_FOLDER_CREATE_METHOD } from './bot-task-folder-create'
import type { WorkerStartContext } from './prepare-worker-start'
import { prepareWorkerStart } from './prepare-worker-start'

export { prepareWorkerStart } from './prepare-worker-start'

export const ORCHESTRATION_WORKER_START_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.workerStart',
    access: {
      kind: 'writes',
      caller: 'from',
      server: 'on',
      targets: {
        task: 'task',
        parent: 'task',
        deps: 'task',
        run: 'run',
        retryOf: 'dispatch',
        terminal: 'worker',
        adoptTaskId: 'task'
      }
    },
    requires: ['accounts'],
    ...notShared('workspace'),
    params: WorkerStartParams,
    handler: async (params, ctx) =>
      dispatchBotTaskWorkspace(params, ctx, async (input) =>
        (await prepareCodeWorkTip(ctx))(await startWorker(input, ctx))
      )
  }),
  defineOrchestrationMethod({
    name: 'orchestration.workerTaskWorkspacePreview',
    access: { kind: 'reads', caller: 'from', targets: {} },
    permission: 'workspace',
    share: 'not-shared',
    params: WorkerTaskWorkspacePreviewParams,
    handler: previewBotTaskWorkspace
  }),
  BOT_TASK_FOLDER_CREATE_METHOD
]

/** worker-start, and a follow-up sent to a finished worker, which is worker-start run for the sender. */
export async function startWorker(
  startParams: WorkerStartInput,
  ctx: WorkerStartContext,
  startFollowUp?: WorkerFollowUp
): Promise<unknown> {
  const { runtime, orchestrationMutation, orchestrationCaller } = ctx
  if (startParams.origin !== undefined && startParams.on) {
    throw new OrchestrationError(
      'invalid_argument',
      "--item can't be combined with --on: worker-start --item starts workers on this computer, where the item is. No effects were applied.",
      { effectsApplied: false }
    )
  }
  // A permission switch during preflight must not change the choice this start inherits.
  const parentPermission =
    startParams.on || startParams.terminal
      ? undefined
      : snapshotCoordinatorChatPermission(orchestrationCaller)
  const checked =
    startParams.origin !== undefined
      ? await checkedWorkerOrigin(startParams.origin, ctx, startFollowUp?.of)
      : undefined
  const prepared = await prepareWorkerStart(
    withCheckedWorkerOrigin(startParams, checked),
    ctx,
    startFollowUp
  )
  const { params, followUp, coordinator, bindRun, helperCreator, taskDeps, existingTask, withRun } =
    prepared
  const db = runtime.getOrchestrationDb()
  const { linkedParams, withLink } = prepareWorkerQuestionLink(
    db,
    params,
    coordinator,
    followUp?.of
  )
  const { mode, chatLineage } = decideStartMode(runtime, db, params, orchestrationCaller, followUp)
  if (params.on) {
    // Remote workers are terminal-only; carry the mode receipt to explain structured-preference fallback.
    const receipt = await startFederatedWorker({
      params: linkedParams,
      runtime,
      db,
      bindRunId: () => bindRun().run.id,
      task: existingTask,
      taskDeps,
      orchestrationMutation,
      callerSession: orchestrationCaller,
      callerScope: ctx.callerScope
    })
    await stopHelperAfterStart(runtime, receipt, orchestrationMutation)
    const placed = receipt && typeof receipt === 'object' ? { ...receipt, mode } : receipt
    return withLink(withRun(withKeepOpenDefault(runtime, params.worktree, placed)))
  }
  const receipt = await startLocalWorker({
    params: {
      ...linkedParams,
      timeoutMs: resolveWorkerStartReadinessTimeoutMs(params.timeoutMs)
    },
    runtime,
    db,
    bindRun: () => bindRun().run,
    taskDeps,
    coordinator,
    callerSession: orchestrationCaller,
    callerScope: ctx.callerScope,
    existingTask,
    orchestrationMutation,
    mode,
    parentPermission,
    chatLineage,
    helperCreator,
    followUp
  })
  await stopHelperAfterStart(runtime, receipt, orchestrationMutation)
  const note = { itemUid: checked?.itemUid, chatLineage, terminal: params.terminal }
  void noteTerminalFallbackOnItem(runtime, note, receipt).catch(warnItemNote)
  const next = withKeepOpenDefault(runtime, params.worktree, withWorkerStartNext(receipt))
  const started = withTerminalUsage(runtime, withLink(withRun(next)))
  return checked && started && typeof started === 'object'
    ? { ...started, linkedItem: checked.linkedItem }
    : started
}

function warnItemNote(error: unknown): void {
  console.warn('[orchestration] item fallback note failed', error)
}
