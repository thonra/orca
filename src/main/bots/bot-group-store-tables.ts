import type { BotGroup } from '../../shared/bots/bot-group'
import { BotGroupSchema } from '../../shared/bots/bot-group-schema'

// The group store's tables, and what keeps their records whole across builds.

export function serializeBotGroupRecord(group: BotGroup): string {
  // The rollback triggers distinguish intentional clears from fields an older writer omits.
  return JSON.stringify({
    ...group,
    remoteMembers: group.remoteMembers ?? [],
    projectGroupCleared: group.projectGroupId === undefined ? true : undefined
  })
}

export function parseBotGroupRecord(record: string): BotGroup {
  return withoutClearedRoster(BotGroupSchema.parse(JSON.parse(record)))
}
/** `put` stores no remote members as an empty list; it reads as none. */
export function withoutClearedRoster(group: BotGroup): BotGroup {
  if (group.remoteMembers?.length !== 0) {
    return group
  }
  const { remoteMembers: _cleared, ...rest } = group
  return rest
}
