import { isRepoOnCatalogHost } from '../../shared/execution-host/execution-host'
import { botTeamTargetSnapshot, type BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'

export function botTeamTarget(runtime: OrcaRuntimeService, id: string): BotTeamTarget | null {
  const [group, ambiguous] = runtime
    .listVisibleProjectGroups()
    .filter((entry) => entry.id === id && isRepoOnCatalogHost(entry))
  return group && !ambiguous ? botTeamTargetSnapshot(group) : null
}

export function assertBotTeamTarget(
  runtime: OrcaRuntimeService,
  target: BotTeamTarget,
  message = 'The reviewed project group changed. Review the team again.'
): void {
  if (JSON.stringify(botTeamTarget(runtime, target.id)) !== JSON.stringify(target)) {
    throw new InvalidArgumentError(message)
  }
}
