import type { BotProjectGroupRef } from '../../../shared/bots/bot-project-groups'
import type { BotProjectGroupScope } from '../../../shared/bots/bot-project-group-scope'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'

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
