import { projectGroupRef, type BotProjectGroupRef } from '../../../shared/bots/bot-project-groups'
import type { BotProjectGroupScope } from '../../../shared/bots/bot-project-group-scope'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import type { ProjectGroup } from '../../../shared/project/groups/project-group-types'

export function botProjectGroupScope(
  botHostId: ExecutionHostId,
  group: BotProjectGroupRef | null
): BotProjectGroupScope {
  if (!group) {
    return null
  }
  if (
    botHostId === LOCAL_EXECUTION_HOST_ID &&
    parseRoutableExecutionHostId(group.hostId)?.kind !== 'runtime'
  ) {
    return { groupId: group.id, executionHostId: group.hostId }
  }
  return group.hostId === botHostId ? { groupId: group.id } : 'outside-catalog'
}

export function botHomeProjectGroup(
  botHostId: ExecutionHostId,
  scope: BotProjectGroupScope | undefined,
  groups: readonly ProjectGroup[]
): BotProjectGroupRef | 'unavailable' | null {
  if (scope === null) {
    return null
  }
  if (!scope || scope === 'outside-catalog') {
    return 'unavailable'
  }
  const matches = groups.filter((group) => {
    if (group.id !== scope.groupId) {
      return false
    }
    const hostId = getRepoExecutionHostId(group)
    return botHostId === LOCAL_EXECUTION_HOST_ID
      ? !hostId.startsWith('runtime:') &&
          (scope.executionHostId === undefined || hostId === scope.executionHostId)
      : hostId === botHostId
  })
  return matches.length === 1 ? projectGroupRef(matches[0]) : 'unavailable'
}
