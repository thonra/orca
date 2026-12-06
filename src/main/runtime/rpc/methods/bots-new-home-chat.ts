import type { BotChatResetParams } from '../../../../shared/rpc-contract/bots-params'
import { runtimeBotChats } from '../../../bots/bot-chat-session'
import { botShareScopeOf } from '../../../bots/team-share/bot-share-chats'
import { createChatOrcaSessionIdResolver } from '../../orchestration/addressing/session-lineage/canonical-orca-session-id'
import { newHomeChatOf } from './bots-caller-home'
import { namedOrCallerBot } from './bots-caller-bot'
import type { RpcContext } from '../core'

/** New Home Chat: from Orca, a script, or the bot's own Home Chat, whatever started its turn. */
export async function newHomeChat(params: BotChatResetParams, context: RpcContext) {
  const { runtime } = context
  runtime.bots.assertEnabled()
  const { bot, caller, callerBot } = namedOrCallerBot(params, context)
  const of = newHomeChatOf({
    scope: botShareScopeOf(context),
    bot,
    caller,
    callerBot,
    rootOf: createChatOrcaSessionIdResolver()
  })
  // Its old Home's queued messages move over; requests it never read are dropped.
  const sessionId = await runtimeBotChats(runtime).reset(bot.id, of)
  return { sessionId }
}
