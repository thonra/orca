import { botGroupRoomMembers, type BotGroup } from '../../shared/bots/bot-group'
import { frozenBotGroupTurnItems } from './bot-group-frozen-turn-items'
import { botChatReads } from './bot-chat-reads'
import type { BotGroupTurnStretch } from '../../shared/bots/bot-group-turn-takeovers'
import { groupTakesOver } from './bot-group-follow-up-delivery'
import type { BotGroupRuntime } from './bot-group-runtime'
import type { NewBotGroupSeatPermissions } from './bot-home-permission-sync'
import { publishMembershipRevocation } from './bot-group-membership-revocation'
import { closeSessions } from './bot-group-member-sessions'

/** Saves `next` as the following revision; members it dropped keep their turns frozen as
 *  they stood, and their sessions close. A default that left falls back to mentions only. */
export async function retireMembers(
  groups: BotGroupRuntime,
  next: BotGroup,
  joined?: NewBotGroupSeatPermissions,
  assertPlacement?: () => void
): Promise<BotGroup> {
  const previous = groups.store.get(next.id)
  const { replyMode } = next
  const group: BotGroup = {
    ...withFormerSessions(previous, next),
    revision: previous.revision + 1,
    replyMode:
      replyMode.kind === 'bot' && !next.members.some((member) => member.botId === replyMode.botId)
        ? { kind: 'mentions' }
        : replyMode
  }
  const kept = new Set(
    botGroupRoomMembers(group)
      .flat()
      .map((member) => member.sessionId)
  )
  const leaving = botGroupRoomMembers(previous)
    .flat()
    .filter((old) => !kept.has(old.sessionId))
  if (leaving.length === 0) {
    groups.store.put(group)
    joined?.save()
    groups.changed()
    return group
  }
  const leavingSessionIds = new Set(leaving.map((member) => member.sessionId))
  const reads = botChatReads(groups.runtime)
  const takesOver = groupTakesOver(groups, group.id)
  const frozen = new Map<string, BotGroupTurnStretch>()
  const leavingTurns = groups.store
    .messages(group.id, Number.MAX_SAFE_INTEGER)
    .flatMap((message) => message.turns.filter((turn) => leavingSessionIds.has(turn.sessionId)))
  for (const turn of leavingTurns) {
    // One turn per read, as the room reads it, so a long chat never has to fit one reply.
    const read = await reads.turnItems(turn.sessionId, [turn], undefined, takesOver)
    for (const [operationId, { items, ...continuation }] of read) {
      frozen.set(operationId, { ...continuation, items: frozenBotGroupTurnItems(items) })
    }
  }
  assertPlacement?.()
  groups.store.transaction(() => {
    groups.store.put(group)
    for (const message of groups.store.messages(group.id, Number.MAX_SAFE_INTEGER)) {
      const retired = message.turns.filter((turn) => leavingSessionIds.has(turn.sessionId))
      if (retired.length === 0) {
        continue
      }
      // A retired turn is owed nothing more, so its pending send goes with it.
      groups.store.delivered(retired.map((turn) => turn.operationId))
      groups.store.update({
        ...message,
        turns: message.turns.map((turn) => {
          if (!leavingSessionIds.has(turn.sessionId)) {
            return turn
          }
          // A turn posted after the reads was never read, so it freezes empty.
          const { items, ...continuation } = frozen.get(turn.operationId) ?? { items: [] }
          return { ...turn, ...continuation, revoked: true, frozenItems: items }
        })
      })
    }
  })
  joined?.save()
  publishMembershipRevocation(leaving)
  await closeSessions(groups, leaving)
  groups.changed()
  return group
}
/** Each room remembers the sessions that left it, so its Session History rows still open it. */
function withFormerSessions(previous: BotGroup, next: BotGroup): BotGroup {
  type Room = Pick<BotGroup, 'members' | 'formerSessionIds'>
  const remember = <T extends Room>(room: T, before: Room | undefined): T => {
    const left = (before?.members ?? [])
      .map((member) => member.sessionId)
      .filter((sessionId) => !room.members.some((member) => member.sessionId === sessionId))
    return left.length === 0
      ? room
      : { ...room, formerSessionIds: [...(room.formerSessionIds ?? []), ...left] }
  }
  return {
    ...remember(next, previous),
    ...(next.threads && {
      threads: next.threads.map((thread) =>
        remember(
          thread,
          previous.threads?.find((entry) => entry.id === thread.id)
        )
      )
    })
  }
}
