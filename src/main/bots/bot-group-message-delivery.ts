import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { isBotGroupPersonPost } from '../../shared/bots/bot-group-turn-takeovers'
import { agentSessionSendBodyFingerprint } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { isGroupStorageBusy, retryBotGroupWrite } from './bot-group-write-retry'
import { UnreadableBotGroupError } from '../runtime/orchestration/db/bot-groups/bot-group-store-db'
import { botWorkAttempt, pendingBotWorkResume } from '../runtime/construction/bot-work-allowed'
import { AutomationLaunchWithdrawnError } from '../automations/launch/automation-launch-gate'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import { requireStructuredHost } from './bot-chat-session'
import { structuredAgentSessionCompactBody } from '../native-chat/agent-session-wire/operations/structured-agent-session-command-turn'
import { botRunAdmission, type BotRunFields } from './bot-run-message-body'
import type { BotGroupRuntime } from './bot-group-runtime'
import { assertTurnActive, recordTurnError } from './bot-group-stopped-turn'
import { botGroupTurnBody } from './bot-group-turn-body'
import { botSessionCliCommand } from './bot-session-cli-command'
import { botGroupRoomTitle } from './bot-group-member-chat-names'
import { sendGroupTurnInMode } from './bot-group-follow-up-delivery'

/** Resolves to the sent body's fingerprint once the member's session took the turn. `run`: the
 *  automation run this post is, sent as that run like a run in any other chat. */
export async function deliverTurn(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  run?: BotRunFields,
  owns: () => boolean = groups.ownsDatabase
): Promise<string | undefined> {
  if (groups.deliveries.has(turn.operationId)) {
    return undefined
  }
  async function submit(context: string, isCurrent: () => boolean): Promise<string | undefined> {
    const host = await requireStructuredHost(groups.runtime, { refuseDuringShutdown: true })
    const journal = isCurrent() && (await host.journalReads(turn.sessionId))
    if (!journal || (await journal.operationSent(turn.operationId))) {
      return undefined
    }
    const beforeRun = () => {
      if (!isCurrent()) {
        throw new Error('Group delivery stopped.')
      }
      if (!run && (message.automationRun || message.memorySource)) {
        const replay = message.automationRun
        const saved =
          replay &&
          groups.runtime
            .listAutomationRuns(replay.automation.id)
            .find((entry) => entry.id === replay.runId)
        if (saved?.status !== 'dispatching' && saved?.status !== 'dispatched') {
          throw new AutomationLaunchWithdrawnError()
        }
      }
      assertTurnActive(groups, message, turn, run)
    }
    beforeRun()
    // A hand-off serves the person's post it continues, whose words and images it carries.
    const original =
      (message.mentioned && message.rootRequestId && groups.store.message(message.rootRequestId)) ||
      message
    const body = message.command
      ? structuredAgentSessionCompactBody(message.command.instructions)
      : botGroupTurnBody({
          message,
          original,
          botName: turn.botName,
          roomName: botGroupRoomTitle(groups.store.get(message.groupId), message.threadId),
          context,
          run,
          cliCommand: botSessionCliCommand(turn.sessionId)
        })
    const outcome = await sendGroupTurnInMode(groups, message, run, {
      kind: 'structured-session',
      host,
      sessionId: turn.sessionId,
      callerKey: `bot-group:${message.threadId ?? message.groupId}:${turn.botId}`,
      turn: {
        body,
        operationId: turn.operationId,
        expectedRuntimeFence: host.deps.store.requireWritableRecord(turn.sessionId).lease
          .runtimeFence,
        // A person's card waits for Resume after a restart or failure, which no room offers.
        ...(!run && !message.command && isBotGroupPersonPost(message)
          ? { personsMessage: true }
          : {}),
        beforeRun,
        admitting: beforeRun,
        ...botRunAdmission(run, beforeRun, turn.sessionId, turn.operationId, body)
      }
    })
    if (outcome.kind === 'refused') {
      throw new Error(outcome.refusal.message)
    }
    return agentSessionSendBodyFingerprint(turn.sessionId, body)
  }

  groups.deliveries.add(turn.operationId)
  try {
    while (!isHostShuttingDown() && !groups.db?.isClosed) {
      let resume: Promise<void> | undefined
      const isCurrent = botWorkAttempt(() => {
        if (isHostShuttingDown() || groups.db?.isClosed) {
          return false
        }
        resume = pendingBotWorkResume(groups.runtime)
        return !resume && (owns?.() ?? true)
      })
      const attempt = { runtime: groups.runtime, ownsDatabase: isCurrent }
      const result = await retryBotGroupWrite(attempt, async () => {
        const context = groups.store.pendingContext(turn.operationId)
        if (context === null) {
          return
        }
        try {
          return { fingerprint: await submit(context, isCurrent) }
        } catch (error) {
          if (error instanceof UnreadableBotGroupError) {
            return
          }
          if (isGroupStorageBusy(error)) {
            throw error
          }
          return { error }
        }
      })
      const fingerprint = result?.fingerprint
      if (result) {
        await retryBotGroupWrite(attempt, () => {
          if ('error' in result) {
            recordTurnError(groups, message.id, turn.operationId, result.error)
          }
          groups.store.delivered([turn.operationId])
          groups.changed(message.groupId)
        })
      }
      if (resume) {
        // Keep the live launch gate and operation until the launcher receives the retry's result.
        if (run && !fingerprint) {
          await resume
          continue
        }
        void resume
          .then(() => deliverTurn(groups, message, turn, run, owns))
          .catch((error: unknown) => console.warn('[bot-groups] could not resume a turn', error))
      }
      return fingerprint
    }
    return undefined
  } catch (error) {
    console.warn('[bot-groups] could not settle a pending turn', error)
    return undefined
  } finally {
    groups.deliveries.delete(turn.operationId)
  }
}
