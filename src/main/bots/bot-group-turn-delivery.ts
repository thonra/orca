import {
  isBotGroupMemberSession,
  type BotGroupMessage,
  type BotGroupTurn
} from '../../shared/bots/bot-group'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { agentSessionSendBodyFingerprint } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { sendAgentTurn } from '../runtime/orchestration/turn-delivery/send-agent-turn'
import { requireStructuredHost } from './bot-chat-session'
import {
  assertBotRunWanted,
  botMessageBody,
  botRunAdmission,
  type BotRunFields
} from './bot-run-message-body'
import type { BotGroupRuntime } from './bot-group-runtime'
import { botGroupTurnBody } from './bot-group-turn-body'

export function assertGroupQueuedMessageAllowed(
  groups: BotGroupRuntime,
  sessionId: string,
  operationId: string
): void {
  if (!isBotGroupMemberSession(sessionId)) {
    return
  }
  const message = groups.store.operationMessage(operationId)
  const turn = message?.turns.find(
    (turn) => turn.operationId === operationId && turn.sessionId === sessionId
  )
  if (!message || !turn) {
    throw new BotFailureError('groupRequestUnverifiable')
  }
  try {
    assertTurnActive(groups, message, turn)
  } catch (error) {
    recordTurnError(groups, message.id, operationId, error)
    groups.changed(message.groupId)
    throw error
  }
}

function assertTurnActive(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  run?: BotRunFields
): void {
  assertBotRunWanted(run)
  const group = groups.store.room(message.groupId, message.threadId)
  if (
    !group.members.some(
      (member) =>
        member.sessionId === turn.sessionId &&
        (member.stoppedThroughSequence ?? 0) < (message.rootSequence ?? message.sequence)
    )
  ) {
    throw new BotFailureError('groupTurnInactive')
  }
  const bot = groups.runtime.bots.list().find((bot) => bot.id === turn.botId)
  if (!bot || bot.paused || !groups.runtime.bots.enabled()) {
    throw new BotFailureError('groupBotUnavailable')
  }
}

function recordTurnError(
  groups: BotGroupRuntime,
  messageId: string,
  operationId: string,
  error: unknown
): void {
  const current = groups.store.message(messageId)
  if (current) {
    groups.store.update({
      ...current,
      turns: current.turns.map((item) =>
        item.operationId === operationId
          ? {
              ...item,
              error: error instanceof Error ? error.message : String(error),
              ...(error instanceof BotFailureError ? { failure: error.data.botFailure } : {})
            }
          : item
      )
    })
  }
}

/** Resolves to the sent body's fingerprint once the member's session took the turn. `run`: the
 *  automation run this post is, sent as that run like a run in any other chat. */
export async function deliverTurn(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  run?: BotRunFields
): Promise<string | undefined> {
  const context = groups.store.pendingContext(turn.operationId)
  if (context === null || groups.deliveries.has(turn.operationId)) {
    return undefined
  }
  groups.deliveries.add(turn.operationId)
  try {
    const host = await requireStructuredHost(groups.runtime)
    if (await (await host.journalReads(turn.sessionId)).operationSent(turn.operationId)) {
      return undefined
    }
    const beforeRun = () => assertTurnActive(groups, message, turn, run)
    beforeRun()
    // A hand-off serves the person's post it continues, whose words and images it carries.
    const original =
      (message.mentioned && message.rootRequestId && groups.store.message(message.rootRequestId)) ||
      message
    const asyncQuestionItemId = turn.asyncQuestionItemId
    const body = asyncQuestionItemId
      ? botMessageBody(message.text)
      : botGroupTurnBody({
          message,
          original,
          botName: turn.botName,
          roomName: groups.store.get(message.groupId).name,
          context,
          run
        })
    const outcome = await sendAgentTurn({
      kind: 'structured-session',
      host,
      sessionId: turn.sessionId,
      callerKey: `bot-group:${message.threadId ?? message.groupId}:${turn.botId}`,
      ...(asyncQuestionItemId ? { admissionOnly: true as const } : {}),
      turn: {
        body,
        operationId: turn.operationId,
        expectedRuntimeFence: host.deps.store.requireWritableRecord(turn.sessionId).lease
          .runtimeFence,
        delivery: asyncQuestionItemId ? 'now' : 'queue',
        ...(asyncQuestionItemId
          ? { expectedAsyncQuestionItemId: asyncQuestionItemId, admitting: beforeRun }
          : {}),
        personsMessage: true,
        beforeRun,
        ...botRunAdmission(run, beforeRun, turn.sessionId, turn.operationId, body)
      }
    })
    if (outcome.kind === 'refused') {
      throw new Error(outcome.refusal.message)
    }
    return agentSessionSendBodyFingerprint(turn.sessionId, body)
  } catch (error) {
    recordTurnError(groups, message.id, turn.operationId, error)
    return undefined
  } finally {
    groups.store.delivered([turn.operationId])
    groups.deliveries.delete(turn.operationId)
    groups.changed(message.groupId)
  }
}
