import {
  BotGroupCreate,
  BotGroupRead,
  BotGroupSend,
  BotGroupAnswerAsyncQuestion,
  BotGroupUpdate,
  BotGroupStop,
  BotGroupDelete,
  BotGroupNewThread,
  BotGroupRenameThread,
  BotGroupReorder
} from '../../../../shared/bots/bot-group'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { sendBotGroupMessage } from '../../../bots/bot-group-delivery'
import { defineMethod, type RpcContext } from '../core'
import { isAgentRpcCaller } from '../callers/rpc-caller-identity'

/** Rooms are run by their human owner, on the desktop or a paired device. */
export function assertBotGroupOwner(
  context: Pick<RpcContext, 'caller'>,
  options?: { humanOnly: true }
): void {
  if (
    (context.caller?.kind === 'desktop' || context.caller?.kind === 'paired-device') &&
    (!options?.humanOnly || !isAgentRpcCaller(context.caller))
  ) {
    return
  }
  throw new Error(
    'Use the group chat as its human owner. Bots use the explicit question or handoff action.'
  )
}

function assertProjectPlacementCaller(context: RpcContext): void {
  if (context.plugin || isAgentRpcCaller(context.caller)) {
    throw new Error('Choose a project group as the room’s human owner.')
  }
}

/** Bots on other computers join or leave only from this computer's own window. */
function assertRemoteRosterCaller(
  context: Pick<RpcContext, 'caller' | 'runtime'>,
  remoteBots: readonly unknown[] | undefined
): void {
  if (remoteBots !== undefined && context.caller?.kind !== 'desktop') {
    throw new Error(
      `To add or remove bots from other computers, use ${context.runtime.readMachineName()}.`
    )
  }
}

export const BOT_GROUP_METHODS = [
  defineMethod({
    name: 'bots.groups.list',
    permission: 'workspace',
    params: null,
    handler: (_params, { runtime }) => ({
      groups: runtime.bots.enabled() ? runtimeBotGroups(runtime).store.listing() : []
    })
  }),
  defineMethod({
    name: 'bots.groups.create',
    permission: 'workspace',
    params: BotGroupCreate,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      assertRemoteRosterCaller(context, params.remoteBots)
      if (params.projectGroup) {
        assertProjectPlacementCaller(context)
      }
      return { group: await runtimeBotGroups(context.runtime).create(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.update',
    permission: 'workspace',
    params: BotGroupUpdate,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      assertRemoteRosterCaller(context, params.remoteBots)
      if (params.projectGroup) {
        assertProjectPlacementCaller(context)
      }
      return { group: await runtimeBotGroups(context.runtime).update(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.reorder',
    permission: 'workspace',
    params: BotGroupReorder,
    handler: (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = runtimeBotGroups(context.runtime)
      groups.store.get(params.groupId)
      groups.store.setSidebarOrder(params.groupId, params.sidebarOrder)
      groups.changed()
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'bots.groups.read',
    permission: 'workspace',
    params: BotGroupRead,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return runtimeBotGroups(context.runtime).read(
        params.groupId,
        params.beforeSequence,
        params.threadId
      )
    }
  }),
  defineMethod({
    name: 'bots.groups.send',
    permission: 'workspace',
    params: BotGroupSend,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      return {
        message: await runtimeBotGroups(context.runtime).send(params, {
          local: context.caller?.kind === 'desktop'
        })
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.answerAsyncQuestion',
    permission: 'workspace',
    params: BotGroupAnswerAsyncQuestion,
    handler: async ({ sessionId, itemId, ...params }, context) => {
      assertBotGroupOwner(context, { humanOnly: true })
      context.runtime.bots.assertEnabled()
      return {
        message: await sendBotGroupMessage(runtimeBotGroups(context.runtime), params, {
          asyncQuestion: { sessionId, itemId }
        })
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.stop',
    permission: 'workspace',
    params: BotGroupStop,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      return {
        results: await runtimeBotGroups(context.runtime).stop(
          params.groupId,
          params.botId,
          params.threadId
        )
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.newThread',
    permission: 'workspace',
    params: BotGroupNewThread,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return runtimeBotGroups(context.runtime).newThread(params.groupId)
    }
  }),
  defineMethod({
    name: 'bots.groups.renameThread',
    permission: 'workspace',
    params: BotGroupRenameThread,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return { group: await runtimeBotGroups(context.runtime).renameThread(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.delete',
    permission: 'workspace',
    params: BotGroupDelete,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      await runtimeBotGroups(context.runtime).delete(params.groupId)
      return { deleted: true }
    }
  })
]
