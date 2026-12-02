import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { BotGroup } from '../../shared/bots/bot-group'
import type { BotTeamDeployment } from '../../shared/bots/bot-team-deployment'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'

export function savedDeployment(
  runtime: OrcaRuntimeService,
  group: BotGroup | null,
  botIds: readonly string[]
): BotTeamDeployment {
  const bots = runtime.bots.list()
  return {
    group,
    bots: botIds.map((id) => {
      const bot = bots.find((entry) => entry.id === id)
      if (!bot) {
        throw new InvalidArgumentError(
          'This deployment completed and one of its bots has since been deleted.'
        )
      }
      return bot
    })
  }
}

export async function restoreCommittedTeam(
  runtime: OrcaRuntimeService,
  group: BotGroup,
  fingerprint: string,
  botIds: readonly string[],
  target?: BotTeamTarget
): Promise<BotTeamDeployment> {
  const saved = group.presetDeployment
  if (
    !saved ||
    saved.fingerprint !== fingerprint ||
    JSON.stringify(saved.botIds) !== JSON.stringify(botIds) ||
    (target && group.projectGroupId !== target.id)
  ) {
    throw new InvalidArgumentError('That group identity is already in use.')
  }
  const result = savedDeployment(runtime, group, botIds)
  if (target) {
    assertBotTeamTarget(runtime, target)
  } else if (!group.projectGroupId || !botTeamTarget(runtime, group.projectGroupId)) {
    throw new InvalidArgumentError('The original project group is unavailable on this computer.')
  }
  await runtime.bots.createGroupHome(group.name, result.bots[0].agent, group)
  if (target) {
    assertBotTeamTarget(runtime, target)
  }
  return result
}
