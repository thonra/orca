import { isOpenBotItemStatus } from '../../../../../../shared/bots/bot-items'
import type { BotItemsRemote } from '../../../../../bots/bot-items-ops'
import {
  CompetingBotTaskReferencesError,
  itemLinksBotTaskReference,
  selectBotTaskReference,
  type BotTaskReference
} from '../../../../../bots/bot-task-workspace-reference'
import { OrchestrationError } from '../../../../orchestration/orchestration-error'
import { sessionCallerOf } from '../../../../orchestration/addressing/orchestration-caller-identity'
import type { RpcContext } from '../../../core'
import { BOT_ITEM_ORIGIN_PREFIX } from '../../bots-items-worker-origin'
import { itemsWriter } from '../../bots-items-caller'
import { resolveItem } from '../../bots-items-write-support'

function refuse(message: string): never {
  throw new OrchestrationError('invalid_argument', message, { effectsApplied: false })
}

async function itemsLinkingTask(
  store: Pick<BotItemsRemote, 'ownedTaskLinks'>,
  botId: string,
  reference: BotTaskReference
): Promise<string[]> {
  const links = await store.ownedTaskLinks(botId)
  return [
    ...new Set(
      links
        .filter((link) => itemLinksBotTaskReference([link], reference))
        .map((link) => link.itemUid)
    )
  ]
}

export async function resolveRoutingTask(
  params: { origin?: string; taskWorkspace: { delivery: string; reference?: string } },
  ctx: Pick<RpcContext, 'runtime' | 'orchestrationCaller'>
) {
  const sessionId = sessionCallerOf(ctx.orchestrationCaller)?.sessionId
  const writer = itemsWriter(sessionId, { runtime: ctx.runtime, pairedDeviceId: undefined })
  const origin = params.origin
  if (origin !== undefined && !origin.startsWith(BOT_ITEM_ORIGIN_PREFIX)) {
    refuse('Select a Bot Item with --item.')
  }
  const store = ctx.runtime.botItems.store()
  const item = origin
    ? await resolveItem(store, origin.slice(BOT_ITEM_ORIGIN_PREFIX.length))
    : undefined
  if (item && item.ownerBotId !== writer.bot.id) {
    refuse('Task routing requires an Item owned by this bot.')
  }
  let reference
  let referenceConflict: string | undefined
  try {
    reference = selectBotTaskReference(
      params.taskWorkspace.reference,
      item ? await store.links(item.uid) : []
    )
  } catch (error) {
    if (
      !(error instanceof CompetingBotTaskReferencesError) ||
      !item ||
      params.taskWorkspace.reference
    ) {
      refuse(error instanceof Error ? error.message : String(error))
    }
    referenceConflict = error.message
  }
  if (!reference && !item) {
    refuse('Provide the full task URL with --task-reference or select the bot’s Item with --item.')
  }
  const itemIds = item
    ? [item.uid]
    : reference
      ? await itemsLinkingTask(store, writer.bot.id, reference)
      : []
  const deliveryKey = (identity: unknown) =>
    JSON.stringify([writer.bot.id, identity, params.taskWorkspace.delivery])
  return {
    botId: writer.bot.id,
    reference,
    referenceConflict,
    label: item ? `Item ${item.number} (${item.title})` : reference!.url,
    itemId: item?.uid,
    itemIds,
    itemOrigins: itemIds.map((id) => `${BOT_ITEM_ORIGIN_PREFIX}${id}`),
    itemNumber: item?.number,
    key: deliveryKey(item?.uid ?? reference?.query),
    urlKey: reference && deliveryKey(reference.query),
    enabled: writer.bot.routeWorkersByTaskWorkspace === true,
    open: !item || isOpenBotItemStatus(item.status),
    origin: item && `${BOT_ITEM_ORIGIN_PREFIX}${item.uid}`
  }
}
