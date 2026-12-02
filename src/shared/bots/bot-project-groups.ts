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
  return {
    filter: filter === 'default' ? 'default' : (readProjectGroupRef(filter) ?? 'all'),
    assignments: Object.fromEntries(
      entries.flatMap(([bot, group]) => {
        const ref = readProjectGroupRef(group)
        return ref ? [[bot, ref]] : []
      })
    )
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
    ? { filter: nextFilter, assignments: Object.fromEntries(retained) }
    : preferences
}
