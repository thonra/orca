import { defineOrchestrationMethod } from '../access/orchestration-method-access'
import { resolveRpcWorkspaceCreatorProvenance } from '../../../callers/workspace-creator-context'
import { BotTaskFolderCreate } from '../../../../../../shared/rpc-contract/workspaces/folder-workspace-params'
import { runKeyedSerializedOperation } from '../../../../../../shared/concurrency/keyed-serialized-operations'
import { folderWorkspaceToWorktree } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import { workspaceMatchesBotTask } from '../../../../../bots/bot-task-workspace-reference'
import { groupForFolder } from '../../../../../bots/bot-task-workspace-groups'
import type { OrcaRuntimeService } from '../../../../orca-runtime'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import type { RpcContext } from '../../../core'
import { BOT_ITEM_ORIGIN_PREFIX } from '../../bots-items-worker-origin'
import { resolveRoutingTask } from './bot-task-workspace-identity'

const pending = new WeakMap<OrcaRuntimeService, Map<string, Promise<void>>>()

async function createOrReuseBotTaskFolder(
  ctx: Pick<RpcContext, 'runtime' | 'orchestrationCaller'>,
  input: Parameters<OrcaRuntimeService['createFolderWorkspace']>[0],
  item: string | undefined,
  reference: string | undefined
) {
  const task = await resolveRoutingTask(
    {
      origin: item ? `${BOT_ITEM_ORIGIN_PREFIX}${item}` : undefined,
      taskWorkspace: { delivery: 'folder', reference }
    },
    ctx
  )
  const { runtime } = ctx
  const queues = pending.get(runtime) ?? new Map<string, Promise<void>>()
  pending.set(runtime, queues)
  return runKeyedSerializedOperation(queues, input.projectGroupId, async () => {
    input.signal?.throwIfAborted()
    if (!task.enabled || !task.open) {
      throw new OrchestrationError(
        'invalid_argument',
        'Task Folder creation requires task routing and an open task.',
        { effectsApplied: false }
      )
    }
    if (task.referenceConflict) {
      throw new OrchestrationError('invalid_argument', task.referenceConflict, {
        effectsApplied: false
      })
    }
    const groups = runtime
      .listVisibleProjectGroups()
      .filter((group) => group.id === input.projectGroupId)
    if (groups.length !== 1) {
      throw new OrchestrationError(
        'invalid_argument',
        'Choose one visible Group for the task Folder.',
        { effectsApplied: false }
      )
    }
    const folders = runtime
      .listVisibleFolderWorkspaces()
      .filter(
        (row) =>
          !row.isArchived &&
          groupForFolder(row, groups) !== undefined &&
          ((row.botTaskItemId && task.itemIds.includes(row.botTaskItemId)) ||
            ((!task.itemId || !row.botTaskItemId) &&
              workspaceMatchesBotTask(folderWorkspaceToWorktree(row), task.reference)))
      )
    if (folders.length > 1) {
      throw new OrchestrationError(
        'invalid_argument',
        'Multiple task Folders match. Choose one with --task-folder.',
        { effectsApplied: false }
      )
    }
    if (folders[0]) {
      return { folderWorkspace: folders[0] }
    }
    return runtime.createFolderWorkspace({
      ...input,
      ...(task.itemId ? { botTaskItemId: task.itemId } : {}),
      ...(task.reference ? { linkedItems: [task.reference.attachment] } : {})
    })
  })
}

export const BOT_TASK_FOLDER_CREATE_METHOD = defineOrchestrationMethod({
  name: 'orchestration.taskFolderCreate',
  access: { kind: 'localOnly', targets: {} },
  permission: 'workspace',
  share: 'not-shared',
  params: BotTaskFolderCreate,
  handler: async ({ taskItem, taskReference, ...input }, context) =>
    createOrReuseBotTaskFolder(
      context,
      {
        ...input,
        signal: context.signal,
        creatorProvenance: resolveRpcWorkspaceCreatorProvenance(context)
      },
      taskItem,
      taskReference
    )
})
