import {
  matchesProjectGroup,
  type BotProjectGroupPreferences
} from '../../../shared/bots/bot-project-groups'
import { botRefKey, type BotRef } from './bot-hosts'

/** Collaboration rooms are listed in All. Only individual bots have a project assignment. */
export function matchesBotProjectGroupFilter(
  { filter, assignments }: BotProjectGroupPreferences,
  bot?: BotRef
): boolean {
  if (filter === 'all') {
    return true
  }
  if (!bot) {
    return false
  }
  const group = assignments[botRefKey(bot)]
  return filter === 'default' ? !group : matchesProjectGroup(group, filter)
}
