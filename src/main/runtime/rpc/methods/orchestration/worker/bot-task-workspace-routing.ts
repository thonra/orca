import type { z } from 'zod'
import type { WorkerTaskWorkspacePreviewParams } from '../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import type {
  TaskWorkspacePlacement,
  TaskWorkspacePlan
} from '../../../../../../shared/rpc-contract/orchestration/task-workspace-routing-params'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { folderIdOfSelector } from '../../../../../../shared/workspace/identity/workspace-scope'
import { resolveHostOwnedSetting } from '../../../../../../shared/settings/host-owned-settings'
import { itemLinksBotTaskReference } from '../../../../../bots/bot-task-workspace-reference'
import { resolveBotTaskWorkspace } from '../../../../../bots/bot-task-workspace-placement'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import {
  findBotTaskWorkspaceDelivery,
  listBotTaskWorktreeClaims
} from '../../../../orchestration/db/worker-dispatch/bot-task-workspace-delivery'
import { runKeyedSerializedOperation } from '../../../../../../shared/concurrency/keyed-serialized-operations'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { resolveWorkerLineage } from '../../../../orchestration/db/dispatch-context/worker-follow-up-lineage'
import { hostQualifiedRepoSelector } from '../../../../workspaces/catalog/runtime-repo-selector'
import type { RpcContext } from '../../../core'
import { BOT_ITEM_ORIGIN_PREFIX } from '../../bots-items-worker-origin'
import { resolveRoutingTask } from './bot-task-workspace-identity'
import type { WorkerStartInput } from './start/worker-start-input'

type RoutingParams = z.infer<typeof WorkerTaskWorkspacePreviewParams>
type RoutingContext = Pick<
  RpcContext,
  'runtime' | 'orchestrationCaller' | 'orchestrationMutation' | 'recordMutationReceipt' | 'signal'
>
type RoutingTask = Awaited<ReturnType<typeof resolveRoutingTask>>

function refuse(message: string): never {
  throw new OrchestrationError('invalid_argument', message, { effectsApplied: false })
}

async function matchesDeliveryOrigin(
  runtime: RoutingContext['runtime'],
  task: RoutingTask,
  originalOrigin: string | null | undefined,
  followUpOrigin: string | null
): Promise<boolean> {
  if (followUpOrigin === originalOrigin) {
    return true
  }
  // A URL-only delivery may acquire an Item on a follow-up.
  if (
    originalOrigin !== null ||
    !task.reference ||
    !followUpOrigin?.startsWith(BOT_ITEM_ORIGIN_PREFIX)
  ) {
    return false
  }
  const store = runtime.botItems.store()
  const item = await store.get(followUpOrigin.slice(BOT_ITEM_ORIGIN_PREFIX.length))
  return (
    item?.ownerBotId === task.botId &&
    itemLinksBotTaskReference(await store.links(item.uid), task.reference)
  )
}

function refuseUnusedCreationOptions(
  params: RoutingParams,
  { workspace }: TaskWorkspacePlacement,
  reason: string
): void {
  const options = [
    ...(params.name ? ['--name'] : []),
    ...(params.baseBranch ? ['--base-branch'] : []),
    ...(params.setup ? ['--setup'] : [])
  ].join(', ')
  if (!options || workspace.kind === 'new-child') {
    return
  }
  const create =
    workspace.kind === 'folder' ? '--task-scope repo --worktree new-child' : '--worktree new-child'
  refuse(
    `Creation options (${options}) apply only to a new worktree, but this start reuses ${workspace.selector}. ${reason} Remove ${options} to reuse it, or pass ${create} to create a worktree.`
  )
}

async function resolvePlan(
  params: RoutingParams,
  ctx: RoutingContext,
  task: RoutingTask,
  db: OrchestrationDb
): Promise<TaskWorkspacePlan> {
  const delivery = findBotTaskWorkspaceDelivery(db, task)
  if (!delivery) {
    if (!task.enabled) {
      refuse('Enable Route workers by task workspace in this bot’s settings to use task routing.')
    }
    if (!task.open) {
      refuse('The Item must be open to dispatch new work.')
    }
    if (task.referenceConflict) {
      refuse(task.referenceConflict)
    }
    const { placement, reason } = await resolveBotTaskWorkspace(
      ctx.runtime,
      { ...params.taskWorkspace, worktree: params.worktree, repo: params.repo },
      {
        ...task,
        includeHiddenProjects: resolveHostOwnedSetting(
          ctx.runtime.requireStore().getSettings(),
          'includeHiddenProjects'
        ),
        claimOf: (id, hostId) => {
          const claims = listBotTaskWorktreeClaims(db, id, hostId)
          if (!claims.length) {
            return undefined
          }
          return claims.some(
            (claim) =>
              claim.bot_id !== task.botId ||
              (typeof claim.origin_ref === 'string' && task.itemOrigins.length
                ? !task.itemOrigins.includes(claim.origin_ref)
                : !task.reference || claim.task_identity !== JSON.stringify(task.reference.query))
          )
            ? 'another-task'
            : 'this-task'
        }
      }
    )
    refuseUnusedCreationOptions(params, placement, reason)
    return { ...placement, reason, action: 'start' }
  }
  const { placement, selectors, createdChild } = delivery
  const { workspace } = placement
  const requested = params.taskWorkspace
  const scope = workspace.kind === 'folder' ? 'folder' : 'repo'
  if (scope !== requested.scope) {
    refuse('This delivery already uses another task scope. Select it or name a distinct delivery.')
  }
  if (requested.group && requested.group !== placement.group.id) {
    refuse(
      `This delivery already belongs to Group ${placement.group.name} (${placement.group.id}).`
    )
  }
  if (
    requested.folder &&
    folderIdOfSelector(requested.folder) !== folderIdOfSelector(placement.folder.selector)
  ) {
    refuse(`This delivery already belongs to task Folder ${placement.folder.selector}.`)
  }
  if (params.repo) {
    const repo = workspace.repoId
      ? await ctx.runtime.showRepo(hostQualifiedRepoSelector(params.repo, placement.group.hostId))
      : undefined
    if (
      !repo ||
      repo.id !== workspace.repoId ||
      getRepoExecutionHostId(repo) !== placement.group.hostId
    ) {
      refuse(
        `This delivery already uses ${workspace.repoId ? `repo id:${workspace.repoId}` : 'Folder scope'}.`
      )
    }
  }
  const used = workspace.kind === 'new-child' ? workspace.parent : workspace.selector
  if (params.worktree === 'new-child') {
    if (!createdChild) {
      refuse(
        `This delivery already uses ${used}. For separate work in a new worktree, use another --delivery.`
      )
    }
  } else if (
    params.worktree &&
    params.worktree !== selectors?.worktree &&
    (workspace.kind === 'new-child' ||
      params.worktree.replace(/^id:/, '') !== workspace.selector.replace(/^id:/, ''))
  ) {
    const resolved =
      workspace.kind === 'worktree'
        ? await ctx.runtime
            .showManagedTerminalWorkspace(params.worktree, placement.group.hostId)
            .catch(() => null)
        : null
    if (
      workspace.kind !== 'worktree' ||
      !resolved ||
      `id:${resolved.id}` !== workspace.selector ||
      resolved.hostId !== placement.group.hostId
    ) {
      refuse(`This delivery already uses ${used}.`)
    }
  }
  const latest = resolveWorkerLineage(db, delivery.row.dispatch_id)?.latest
  const continuation = latest && db.getWorkerDispatch(latest.id)
  const origin = db.getDispatchContextById(delivery.row.dispatch_id)?.origin_ref
  const worker =
    continuation &&
    continuation.worktree_id === delivery.row.worktree_id &&
    (await matchesDeliveryOrigin(ctx.runtime, task, origin, latest.origin_ref))
      ? continuation
      : delivery.row
  return {
    ...placement,
    reason: `Delivery "${requested.delivery}" already has this worker.`,
    action: 'continue',
    dispatchId: worker.dispatch_id,
    state: worker.state,
    ...(worker.last_error ? { lastError: worker.last_error } : {})
  }
}

export async function previewBotTaskWorkspace(params: RoutingParams, ctx: RoutingContext) {
  const task = await resolveRoutingTask(params, ctx)
  return resolvePlan(params, ctx, task, ctx.runtime.getOrchestrationDb())
}

const pending = new WeakMap<OrchestrationDb, Map<string, Promise<void>>>()

/** Recheck inside one routing queue so different tasks cannot claim the same unbound child. */
export async function dispatchBotTaskWorkspace(
  params: WorkerStartInput,
  ctx: RoutingContext,
  start: (input: WorkerStartInput) => Promise<unknown>
): Promise<unknown> {
  if (!params.taskWorkspace) {
    return start(params)
  }
  if (params.on || params.terminal || params.task || params.retryOf || params.crossStoreParent) {
    refuse(
      'Task routing takes a new brief from a bot’s chat. Use the existing dispatch for follow-ups or recovery.'
    )
  }
  const routing = { ...params, taskWorkspace: params.taskWorkspace }
  const task = await resolveRoutingTask(routing, ctx)
  const db = ctx.runtime.getOrchestrationDb()
  const queues = pending.get(db) ?? new Map<string, Promise<void>>()
  pending.set(db, queues)
  const execute = async () => {
    ctx.signal?.throwIfAborted()
    const plan = await resolvePlan(routing, ctx, task, db)
    if (plan.action === 'continue') {
      const result = { dispatchId: plan.dispatchId, taskWorkspacePlan: plan }
      // An existing delivery never inserts a Dispatch, so checkpoint its request here.
      if (ctx.orchestrationMutation) {
        db.beginMutationReceipt(ctx.orchestrationMutation)
        ctx.recordMutationReceipt?.(result)
      }
      return result
    }
    const { group, folder, workspace } = plan
    const create = workspace.kind === 'new-child'
    const started = await start({
      ...params,
      origin: task.origin,
      worktree: create ? 'new-child' : workspace.selector,
      repo: create ? `id:${workspace.repoId}` : undefined,
      ...(create
        ? {
            taskParentFolder: workspace.parent,
            taskWorkspaceReference: task.reference?.attachment
          }
        : {}),
      taskWorkspaceDelivery: {
        key: task.key,
        urlAlias: task.itemId ? task.urlKey : undefined,
        placement: { group, folder, workspace },
        selectors: { worktree: params.worktree }
      }
    })
    return { ...(started && typeof started === 'object' ? started : {}), taskWorkspacePlan: plan }
  }
  return runKeyedSerializedOperation(queues, 'routing', execute)
}
