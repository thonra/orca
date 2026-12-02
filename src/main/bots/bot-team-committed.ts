import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { BotGroup } from '../../shared/bots/bot-group'
import {
  presetTeamMemberMatches,
  type BotTeamDeployment
} from '../../shared/bots/bot-team-deployment'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'
import { writeBotTeamReceipt, type PendingBotTeamReceipt } from './bot-team-deployment-store'
import { assertMemberProjectTargets } from './bot-team-review'
import { durableDeploymentBots, persistSidebarProjects } from './bot-team-deployment-members'
import { restoreRecoveredHomes } from './bot-team-deployment-recovery'
import { createPausedTeamAutomations } from './bot-team-automations'

export function savedDeployment(
  runtime: OrcaRuntimeService,
  group: BotGroup | null,
  botIds: readonly string[]
): BotTeamDeployment {
  const bots = durableDeploymentBots(runtime)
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
    JSON.stringify(saved.botIds) !== JSON.stringify(botIds)
  ) {
    throw new InvalidArgumentError('That group identity is already in use.')
  }
  const result = savedDeployment(runtime, group, botIds)
  if (target) {
    assertBotTeamTarget(runtime, target)
  }
  await runtime.bots.createGroupHome(group.name, result.bots[0].agent, group)
  if (target) {
    assertBotTeamTarget(runtime, target)
  }
  return result
}

export async function finishSavedTeam(
  runtime: OrcaRuntimeService,
  group: BotGroup,
  receipt: PendingBotTeamReceipt,
  fingerprint: string
): Promise<BotTeamDeployment> {
  const saved = group.presetDeployment
  const {
    submission: { id, draft },
    target: reviewedTarget
  } = receipt
  if (
    group.id !== id ||
    saved?.fingerprint !== fingerprint ||
    saved.botIds.length !== draft.members.length
  ) {
    throw new InvalidArgumentError('That group identity is already in use.')
  }
  const { bots } = savedDeployment(runtime, group, saved.botIds)
  if (
    draft.members.some(({ id: roleId }, index) => !presetTeamMemberMatches(bots[index], id, roleId))
  ) {
    throw new InvalidArgumentError('The saved team members changed. Review the deployment again.')
  }
  const target = reviewedTarget ?? botTeamTarget(runtime, draft.projectGroupId)
  if (
    !target ||
    target.id !== draft.projectGroupId ||
    (!reviewedTarget && target.createdAt !== receipt.projectCreatedAt)
  ) {
    throw new InvalidArgumentError('The reviewed project group changed. Review the team again.')
  }
  const requireTargets = (): void => {
    assertBotTeamTarget(runtime, target)
    assertMemberProjectTargets(runtime, draft)
  }
  requireTargets()
  await restoreRecoveredHomes(runtime, receipt, requireTargets)
  const result = await restoreCommittedTeam(runtime, group, fingerprint, saved.botIds, target)
  requireTargets()
  await createPausedTeamAutomations(runtime, id, draft, result.bots, requireTargets)
  requireTargets()
  await persistSidebarProjects(runtime, draft, saved.botIds)
  requireTargets()
  await writeBotTeamReceipt(id, { state: 'complete', ...saved, single: false, target })
  return result
}
