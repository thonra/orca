import {
  BotGroupCreate,
  BotGroupRead,
  BotGroupTurnRows,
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
import { discoverStoredBotGroups } from '../../../bots/bot-group-runtime-registry'
import { loadBotSubsystems } from '../../construction/bot-subsystems-slot'
import { loadOrchestrationDbClass } from '../../orchestration/db/orchestration-db-class'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, type RpcContext } from '../core'
import { isAgentRpcCaller } from '../callers/rpc-caller-identity'

async function botGroups(runtime: OrcaRuntimeService) {
  // Room storage may create the orchestration DB synchronously.
  const [bots] = await Promise.all([loadBotSubsystems(), loadOrchestrationDbClass()])
  return bots.runtimeBotGroups(runtime)
}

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

/** Paired callers without a desktop tab bar (phones, relayed phones) open the room tab on the host. */
function opensRoomTabOnHost(
  context: Pick<RpcContext, 'caller'>,
  requested: boolean | undefined
): boolean {
  return requested ?? context.caller?.kind === 'paired-device'
}

export const BOT_GROUP_METHODS = [
  defineMethod({
    name: 'bots.groups.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime }) => {
      const groups = runtime.bots.enabled() ? await discoverStoredBotGroups(runtime) : null
      return { groups: groups?.store.listing() ?? [] }
    }
  }),
  defineMethod({
    name: 'bots.groups.create',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupCreate,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      assertRemoteRosterCaller(context, params.remoteBots)
      if (params.projectGroup) {
        assertProjectPlacementCaller(context)
      }
      const groups = await botGroups(context.runtime)
      return {
        group: await groups.create(params, {
          openTab: opensRoomTabOnHost(context, params.openTab)
        })
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.update',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupUpdate,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      assertRemoteRosterCaller(context, params.remoteBots)
      if (params.projectGroup) {
        assertProjectPlacementCaller(context)
      }
      const groups = await botGroups(context.runtime)
      return { group: await groups.update(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.reorder',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupReorder,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = await botGroups(context.runtime)
      groups.store.get(params.groupId)
      groups.store.setSidebarOrder(params.groupId, params.sidebarOrder)
      groups.changed()
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'bots.groups.read',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupRead,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = await botGroups(context.runtime)
      return groups.read(params)
    }
  }),
  defineMethod({
    name: 'bots.groups.turnRows',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupTurnRows,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = await botGroups(context.runtime)
      return {
        items: await groups.turnRows(params, context.signal)
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.send',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupSend,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      const groups = await botGroups(context.runtime)
      return {
        message: await groups.send(params, {
          local: context.caller?.kind === 'desktop'
        })
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.answerAsyncQuestion',
    permission: 'workspace',
    share: 'not-shared',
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
    share: 'not-shared',
    params: BotGroupStop,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      const groups = await botGroups(context.runtime)
      return {
        results: await groups.stop(params.groupId, params.botId, params.threadId)
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.newThread',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupNewThread,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = await botGroups(context.runtime)
      return groups.newThread(params.groupId, {
        openTab: opensRoomTabOnHost(context, params.openTab)
      })
    }
  }),
  defineMethod({
    name: 'bots.groups.renameThread',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupRenameThread,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = await botGroups(context.runtime)
      return { group: await groups.renameThread(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupDelete,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      const groups = await botGroups(context.runtime)
      await groups.delete(params.groupId)
      return { deleted: true }
    }
  })
]
