import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSession } from '../native-chat/session/structured/use-structured-agent-session'
import { useNativeChatAsyncQuestions } from '../native-chat/prompts/use-native-chat-async-questions'
import { useStructuredAgentSessionAsyncQuestionSkip } from '../native-chat/prompts/use-structured-agent-session-async-question-skip'
import {
  NativeChatAsyncQuestionAnnouncement,
  structuredAsyncQuestionSource
} from '../native-chat/prompts/NativeChatStructuredAsyncQuestion'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { QueuedMessageCard } from '../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import type { AskPrompt } from '../../../../shared/native-chat/input/questions/native-chat-ask-types'
import {
  structuredAgentSessionHostExecutionArgs,
  useStructuredAgentSessionHostExecution
} from '@/components/native-chat/session/status/structured-agent-session-status-hooks'
import {
  createBotGroupJournalIndexer,
  type BotGroupLiveReader,
  type BotGroupTurn
} from '../../../../shared/bots/bot-group'
import { rowsBesideStreamedText } from '../../../../shared/agent-session/view/structured-agent-session-streamed-text-rows'
import { structuredAgentTurnAnchors } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-membership'
import { useBotGroupSessionHistoryPaging } from './use-bot-group-session-history-paging'

/** The question a member asked without stopping, as its own chat would show it. */
export type BotGroupMemberAsyncQuestion = {
  prompt: AskPrompt
  /** The asked row, on a host that answers it by id; otherwise the answer posts to the room. */
  itemId: string | null
  dismiss: () => void
  ownerKey: string
  answerPending: boolean
}

export type BotGroupSession = ReturnType<typeof useStructuredAgentSession> & {
  agent: string
  groupTurnItems: BotGroupLiveReader
  asyncQuestion: BotGroupMemberAsyncQuestion | null
  /** What still queues a posted answer: the member's queue cards and the steers its host holds. */
  answerCards: readonly Pick<QueuedMessageCard, 'messageId' | 'hold'>[]
}

export function useBotGroupSessions(): {
  sessions: ReadonlyMap<string, BotGroupSession>
  report: (sessionId: string, session: BotGroupSession | null) => void
} {
  const [sessions, setSessions] = useState<ReadonlyMap<string, BotGroupSession>>(() => new Map())
  const mountedRef = useRef(true)
  const [pending] = useState(() => new Map<string, BotGroupSession | null>())
  const flushScheduledRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      pending.clear()
    }
  }, [pending])
  const report = useCallback(
    (sessionId: string, session: BotGroupSession | null) => {
      pending.set(sessionId, session)
      if (flushScheduledRef.current) {
        return
      }
      flushScheduledRef.current = true
      // Coalesce reader fan-in outside passive effects and off DefaultLane so staggered SyncLane updates across many bots cannot trip React #185.
      queueMicrotask(() => {
        flushScheduledRef.current = false
        if (!mountedRef.current || pending.size === 0) {
          return
        }
        const batch = [...pending.entries()]
        pending.clear()
        startTransition(() =>
          setSessions((current) => {
            let next: Map<string, BotGroupSession> | null = null
            for (const [id, value] of batch) {
              if (value ? current.get(id) === value : !current.has(id)) {
                continue
              }
              if (next === null) {
                next = new Map(current)
              }
              if (value) {
                next.set(id, value)
              } else {
                next.delete(id)
              }
            }
            return next ?? current
          })
        )
      })
    },
    [pending]
  )
  return { sessions, report }
}

export const BotGroupSessionReader = memo(function BotGroupSessionReader({
  target,
  turn,
  chosen = false,
  visible,
  report
}: {
  /** The group's host, which runs its members' sessions. */
  target: RuntimeClientTarget
  turn: Pick<BotGroupTurn, 'sessionId' | 'agent'> & {
    operationIds: readonly string[]
    /** The room's person posts, whose steer into a turn a person's post opened takes its reply. */
    personOperationIds?: ReadonlySet<string>
  }
  chosen?: boolean
  visible: boolean
  report: (sessionId: string, session: BotGroupSession | null) => void
}): React.JSX.Element {
  const hostExecution = useStructuredAgentSessionHostExecution(turn.sessionId, target)
  const activeAgent = hostExecution.agent ?? turn.agent
  const controller = useStructuredAgentSession({
    sessionId: turn.sessionId,
    agent: activeAgent,
    target,
    isVisible: visible,
    readRailOutline: false,
    readComposerOptions: chosen,
    queueFollowUps: true,
    ...structuredAgentSessionHostExecutionArgs(hostExecution)
  })
  const structure = rowsBesideStreamedText(controller.journalItems)
  const turnAnchors = useMemo(
    () => structuredAgentTurnAnchors(structure, controller.submissions),
    [structure, controller.submissions]
  )
  const indexJournal = useMemo(() => createBotGroupJournalIndexer(), [])
  const persons = turn.personOperationIds
  const takesOver = useMemo(
    () => (persons ? (operationId: string) => persons.has(operationId) : undefined),
    [persons]
  )
  const journal = useMemo(
    () =>
      indexJournal(
        {
          items: controller.journalItems,
          submissions: controller.submissions,
          latestTurn: controller.latestTurn
        },
        turn.operationIds,
        turnAnchors,
        takesOver
      ),
    [
      indexJournal,
      controller.journalItems,
      controller.submissions,
      controller.latestTurn,
      turn.operationIds,
      turnAnchors,
      takesOver
    ]
  )
  useBotGroupSessionHistoryPaging({
    target,
    sessionId: turn.sessionId,
    operationIds: turn.operationIds,
    visible,
    epoch: controller.epoch,
    readCurrent: controller.readCurrent,
    hasOlder: controller.hasOlder,
    loadingOlder: controller.loadingOlder,
    olderHistoryGeneration: controller.olderHistoryGeneration,
    journal,
    oldestSequence: controller.journalItems[0]?.sequence ?? null,
    holdsQueuedMessage: controller.queuedMessages.holds,
    loadOlder: controller.loadOlder,
    retainHistory: controller.retainHistory,
    trimHistory: controller.trimHistory
  })
  const { asyncQuestion, answerCards, announcement } = useMemberAsyncQuestion(
    target,
    turn.sessionId,
    activeAgent,
    controller
  )
  const session = useMemo(
    () => ({
      ...controller,
      agent: activeAgent,
      groupTurnItems: journal,
      asyncQuestion,
      answerCards
    }),
    [controller, activeAgent, journal, asyncQuestion, answerCards]
  )
  useEffect(() => {
    report(turn.sessionId, session)
  }, [turn.sessionId, report, session])
  useEffect(() => () => report(turn.sessionId, null), [turn.sessionId, report])
  return <NativeChatAsyncQuestionAnnouncement announcement={announcement} />
})

/** Reads a member's async question with the inputs its own chat pane uses. */
function useMemberAsyncQuestion(
  target: RuntimeClientTarget,
  sessionId: string,
  agent: string,
  controller: Pick<
    ReturnType<typeof useStructuredAgentSession>,
    'epoch' | 'messages' | 'prompts' | 'queuedMessages' | 'readCurrent' | 'status'
  >
): Pick<BotGroupSession, 'asyncQuestion' | 'answerCards'> &
  Pick<ReturnType<typeof useNativeChatAsyncQuestions>, 'announcement'> {
  const skip = useStructuredAgentSessionAsyncQuestionSkip(target, sessionId)
  const targeted =
    useStructuredAgentSessionHostCapabilityState(
      target,
      BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY
    ) === 'supported'
  const { epoch } = controller
  const paneKey = chatPaneKey(sessionId)
  const { sourceKey, sourceScope } = useMemo(
    () => structuredAsyncQuestionSource(target, agent, sessionId, epoch),
    [target, agent, sessionId, epoch]
  )
  const queuedCards = controller.queuedMessages.cards
  const queuedTexts = useMemo(() => queuedCards.map((card) => card.text), [queuedCards])
  const { prompt, itemId, announcement, dismiss, ownerKey, answerPending, heldSteers } =
    useNativeChatAsyncQuestions({
      paneKey,
      sourceKey,
      sourceScope,
      viewKey: paneKey,
      messages: controller.messages,
      settled:
        controller.status === 'ready' &&
        controller.prompts.length === 0 &&
        (!targeted || controller.readCurrent),
      queuedTexts,
      skip,
      targeted
    })
  const asyncQuestion = useMemo(
    () =>
      prompt
        ? {
            prompt,
            itemId: targeted ? (itemId ?? null) : null,
            dismiss: () => dismiss(),
            ownerKey,
            answerPending
          }
        : null,
    [prompt, itemId, targeted, dismiss, ownerKey, answerPending]
  )
  const answerCards = useMemo(
    () => (heldSteers.length > 0 ? [...queuedCards, ...heldSteers] : queuedCards),
    [queuedCards, heldSteers]
  )
  return { asyncQuestion, answerCards, announcement }
}
