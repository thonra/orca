import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import type { z } from 'zod'
import type { BotGroupMessage, BotGroupSend } from '../../shared/bots/bot-group'
import { botGroupAudience } from '../../shared/bots/bot-group-mentions'
import { BOT_GROUP_THREAD_TITLE_MAX_LENGTH } from '../../shared/bots/bot-group-schema'
import { stripSentImagePromptMarkers } from '../../shared/native-chat/transcript/images/native-chat-sent-image-prompt-markers'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import {
  getAgentSessionAttachmentClaimer,
  getAgentSessionAttachmentStore
} from '../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { hasAttachmentStoreReference } from './bot-attachment-images'
import { admitBotGroupMessageAttachments, botGroupMessageSummary } from './bot-group-attachments'
import { requireStructuredHost } from './bot-chat-session'
import { requireGroupBots } from './bot-group-membership'
import type { BotGroupRuntime } from './bot-group-runtime'
import { settleDeadGroupMailTurns } from './bot-group-dead-mail-turns'
import { reserveGroupTurns } from './bot-group-turn-reservation'
import { deliverRemoteAsks } from './bot-group-remote'
import { collectRemoteAnswers, presentPageAnswers } from './bot-group-remote-answers'
import { remoteAsksFor } from './bot-group-remote-question'
import { assertGroupQueuedMessageAllowed, deliverTurn } from './bot-group-turn-delivery'

export { assertGroupQueuedMessageAllowed, deliverTurn }

export type SendBotGroupMessageOptions = {
  /** This host's own window sent: local dropped images are copied into the store. */
  local?: boolean
}

type GroupAsyncQuestion = { sessionId: string; itemId: string }
type GroupPost = z.infer<typeof BotGroupSend>

export function sendBotGroupMessage(
  groups: BotGroupRuntime,
  input: GroupPost,
  options?: SendBotGroupMessageOptions
): Promise<BotGroupMessage>
export function sendBotGroupMessage(
  groups: BotGroupRuntime,
  input: Omit<GroupPost, 'revision' | 'images'>,
  options: { asyncQuestion: GroupAsyncQuestion }
): Promise<BotGroupMessage | null>
export async function sendBotGroupMessage(
  groups: BotGroupRuntime,
  input: Omit<GroupPost, 'revision'> & { revision?: number },
  options: SendBotGroupMessageOptions & { asyncQuestion?: GroupAsyncQuestion } = {}
): Promise<BotGroupMessage | null> {
  const { asyncQuestion } = options
  // The remote questions of a post stored by this call; a replayed send dispatches none.
  let remoteBodies: Map<string, string> | null = null
  const message = await runKeyedSerializedOperation(groups.queues, input.groupId, async () => {
    const existing = groups.store.message(input.messageId)
    if (existing) {
      if (
        existing.groupId !== input.groupId ||
        existing.threadId !== input.threadId ||
        existing.text !== input.text ||
        existing.turns[0]?.asyncQuestionItemId !== asyncQuestion?.itemId ||
        (asyncQuestion && existing.turns[0]?.sessionId !== asyncQuestion.sessionId) ||
        (existing.images?.length ?? 0) !== (input.images?.length ?? 0)
      ) {
        throw new BotFailureError('groupMessageIdReused')
      }
      return existing
    }
    const group = groups.store.room(input.groupId, input.threadId)
    if (!asyncQuestion && group.revision !== input.revision) {
      throw new BotFailureError('groupChangedBeforeSend')
    }
    if (group.members.length === 0) {
      throw new BotFailureError('groupEmptyBeforeSend')
    }
    const bots = requireGroupBots(
      groups,
      group.members.map((member) => member.botId)
    )
    const requestedImages = input.images ?? []
    const asking =
      asyncQuestion && group.members.find((member) => member.sessionId === asyncQuestion.sessionId)
    if (asyncQuestion && (!asking || !(await groupAsyncQuestionIsOpen(groups, asyncQuestion)))) {
      return null
    }
    const audience = asking
      ? [asking.botId]
      : botGroupAudience(
          stripSentImagePromptMarkers(input.text, requestedImages.length),
          group,
          bots
        )
    if (requestedImages.length > 0 || hasAttachmentStoreReference(input.text)) {
      await groups.runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
    }
    const images = await admitBotGroupMessageAttachments(
      {
        store: getAgentSessionAttachmentStore(),
        local: options.local === true,
        claim: getAgentSessionAttachmentClaimer(),
        memberSessionIds: group.members.map((member) => member.sessionId)
      },
      input.text,
      requestedImages
    )
    const { turns, contexts, history, completed } = await reserveGroupTurns(
      groups,
      group,
      input.threadId,
      bots,
      audience
    )
    const remote = remoteAsksFor(
      group,
      audience,
      history,
      completed,
      { id: input.messageId, text: input.text, images },
      groups.store.get(group.id).name
    )
    const stored = groups.store.append(
      {
        id: input.messageId,
        groupId: group.id,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        author: { kind: 'owner' },
        text: input.text,
        ...(images.length > 0 ? { images } : {}),
        createdAt: Date.now(),
        turns: asyncQuestion
          ? turns.map((turn) => ({ ...turn, asyncQuestionItemId: asyncQuestion.itemId }))
          : turns,
        ...(remote ? { remoteAsks: remote.asks } : {})
      },
      contexts
    )
    groups.store.setLatest(
      group.id,
      { authorName: null, text: botGroupMessageSummary(stored), at: stored.createdAt },
      { post: stored.sequence }
    )
    if (input.threadId) {
      titleThread(groups, input.threadId, stored)
    }
    remoteBodies = remote?.bodies ?? null
    if (asyncQuestion) {
      for (const turn of stored.turns) {
        await deliverTurn(groups, stored, turn)
      }
      return groups.store.message(stored.id) ?? stored
    }
    return stored
  })
  if (!message || asyncQuestion) {
    return message
  }
  // Marks its asks in flight before any reader can see the post.
  void deliverRemoteAsks(groups, message, remoteBodies)
  groups.changed(message.groupId)
  for (const turn of message.turns) {
    void deliverTurn(groups, message, turn)
  }
  return message
}

async function groupAsyncQuestionIsOpen(
  groups: BotGroupRuntime,
  { sessionId, itemId }: GroupAsyncQuestion
): Promise<boolean> {
  const host = await requireStructuredHost(groups.runtime)
  const { journal } = await host.conversation(sessionId)
  const [status, queued] = await Promise.all([
    journal.reads.statusState(),
    journal.queuedMessages.list()
  ])
  return (
    status.summary.openAsyncQuestion?.itemId === itemId &&
    status.pendingPromptIds.length === 0 &&
    host.deps.store.getRecord(sessionId)?.asyncQuestionsSkippedThrough !== itemId &&
    !queued.some((card) => card.asyncQuestionItemId === itemId)
  )
}

/** A thread is named by its first post, cut to one line, unless its owner named it first. */
function titleThread(groups: BotGroupRuntime, threadId: string, message: BotGroupMessage): void {
  const group = groups.store.get(message.groupId)
  if (group.threads?.find((thread) => thread.id === threadId)?.title) {
    return
  }
  const title = botGroupMessageSummary(message).slice(0, BOT_GROUP_THREAD_TITLE_MAX_LENGTH)
  const titled = {
    ...group,
    threads: group.threads?.map((thread) =>
      thread.id === threadId ? { ...thread, title } : thread
    )
  }
  groups.store.put(titled)
  groups.named(titled)
}

/** At startup: a crash between reservation and native admission replays the same operation,
 *  never a fresh turn. */
export function resumePendingGroupDeliveries(groups: BotGroupRuntime): void {
  if (!groups.runtime.bots.enabled()) {
    return
  }
  for (const { message, turn } of groups.store.pending()) {
    void deliverTurn(groups, message, turn)
  }
}

/** One room's latest page; its `group` carries that room's member sessions. */
export function readBotGroup(
  groups: BotGroupRuntime,
  groupId: string,
  beforeSequence?: number,
  threadId?: string
) {
  const group = groups.store.room(groupId, threadId)
  const messages = collectRemoteAnswers(
    groups,
    groups.store.roomMessages(groupId, threadId, 40, beforeSequence)
  )
  settleDeadGroupMailTurns(groups, messages)
  return {
    group,
    // Saved replies feed later posts' context only; the room renders each turn from its chat.
    messages: presentPageAnswers(messages).map((message) => ({
      ...message,
      turns: message.turns.map(({ reply: _reply, ...turn }) => turn)
    })),
    hasEarlier:
      messages.length > 0 &&
      groups.store.roomMessages(groupId, threadId, 1, messages[0].sequence).length > 0
  }
}
