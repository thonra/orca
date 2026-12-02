import {
  getRepoExecutionHostId,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../execution-host/execution-host'
import type { ProjectGroup } from '../project/groups/project-group-types'

export type BotProjectGroupRef = { hostId: ExecutionHostId; id: string }
export type BotProjectGroupFilter = 'all' | 'default' | BotProjectGroupRef

export type BotProjectGroupPreferences = {
  filter: BotProjectGroupFilter
  assignments: Readonly<Record<string, BotProjectGroupRef>>
  explicitDefaultAssignments?: readonly string[]
}

export const DEFAULT_BOT_PROJECT_GROUPS: BotProjectGroupPreferences = {
  filter: 'all',
  assignments: {}
}

export function projectGroupRef(group: ProjectGroup): BotProjectGroupRef {
  return { hostId: getRepoExecutionHostId(group), id: group.id }
}

export function botProjectGroupKey({ hostId, id }: BotProjectGroupRef): string {
  return JSON.stringify([hostId, id])
}

/** A Bot's ID identifies it only on its own host. */
export function botRefKey({ hostId, id }: BotProjectGroupRef): string {
  return `${hostId}\u0000${id}`
}

export function matchesProjectGroup(
  left: BotProjectGroupRef | null | undefined,
  right: BotProjectGroupRef | null | undefined
): boolean {
  return left?.hostId === right?.hostId && left?.id === right?.id
}

export function readProjectGroupRef(value: unknown): BotProjectGroupRef | undefined {
  if (typeof value !== 'object' || value === null || !('id' in value) || !('hostId' in value)) {
    return undefined
  }
  const hostId =
    typeof value.hostId === 'string' ? parseRoutableExecutionHostId(value.hostId)?.id : undefined
  return hostId && typeof value.id === 'string' && value.id ? { hostId, id: value.id } : undefined
}

export function normalizeBotProjectGroups(value: unknown): BotProjectGroupPreferences {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_BOT_PROJECT_GROUPS
  }
  const filter = 'filter' in value ? value.filter : undefined
  const assignments = 'assignments' in value ? value.assignments : undefined
  const entries =
    typeof assignments === 'object' && assignments !== null ? Object.entries(assignments) : []
  const validAssignments = Object.fromEntries(
    entries.flatMap(([bot, group]) => {
      const ref = readProjectGroupRef(group)
      return ref ? [[bot, ref]] : []
    })
  )
  const explicit = 'explicitDefaultAssignments' in value ? value.explicitDefaultAssignments : null
  const explicitDefaults = Array.isArray(explicit)
    ? [
        ...new Set(
          explicit.filter(
            (key): key is string => typeof key === 'string' && !Object.hasOwn(validAssignments, key)
          )
        )
      ]
    : []
  return {
    filter: filter === 'default' ? 'default' : (readProjectGroupRef(filter) ?? 'all'),
    assignments: validAssignments,
    ...(explicitDefaults.length ? { explicitDefaultAssignments: explicitDefaults } : {})
  }
}

export function updateBotProjectGroupAssignment(
  preferences: BotProjectGroupPreferences,
  bot: BotProjectGroupRef,
  group: BotProjectGroupRef | null,
  rememberDefault = false
): BotProjectGroupPreferences {
  const key = botRefKey(bot)
  const { explicitDefaultAssignments = [], ...current } = preferences
  const isExplicitDefault = explicitDefaultAssignments.includes(key)
  const nextExplicitDefault = group === null && rememberDefault
  if (
    matchesProjectGroup(current.assignments[key], group) &&
    isExplicitDefault === nextExplicitDefault
  ) {
    return preferences
  }
  const assignments = { ...current.assignments }
  if (group) {
    assignments[key] = group
  } else {
    delete assignments[key]
  }
  const defaults = explicitDefaultAssignments.filter((existing) => existing !== key)
  if (nextExplicitDefault) {
    defaults.push(key)
  }
  return {
    ...current,
    assignments,
    ...(defaults.length ? { explicitDefaultAssignments: defaults } : {})
  }
}

/** Absence only clears a binding when the group's catalog has confirmed it. */
export function pruneBotProjectGroups(
  preferences: BotProjectGroupPreferences,
  isRemoved: (group: BotProjectGroupRef) => boolean
): BotProjectGroupPreferences {
  const { assignments, filter } = preferences
  const entries = Object.entries(assignments)
  const retained = entries.filter(([, group]) => !isRemoved(group))
  const nextFilter = typeof filter === 'object' && isRemoved(filter) ? 'all' : filter
  return retained.length !== entries.length || nextFilter !== filter
    ? { ...preferences, filter: nextFilter, assignments: Object.fromEntries(retained) }
    : preferences
}
