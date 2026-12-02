import { createHmac } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import {
  presetTeamMemberMatches,
  type BotTeamDraft,
  type BotTeamMemberDraft
} from '../../shared/bots/bot-team-deployment'
import type {
  BotTeamRecoveryDetails,
  BotTeamRecoveryPlacement,
  BotTeamRecoverySelection
} from '../../shared/bots/bot-team-deployment-recovery'
import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import {
  readBotTeamReceipt,
  writeBotTeamReceipt,
  type PendingBotTeamReceipt
} from './bot-team-deployment-store'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { teamDeploymentHost } from './bot-team-deployment-host'
import { runtimeBotGroups } from './bot-group-runtime'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'
import { assertMemberProjectTargets, validateBotTeamDraft } from './bot-team-review'

function savedMember(bots: Bot[], id: string, roleId: string): Bot | undefined {
  return bots.find((bot) => presetTeamMemberMatches(bot, id, roleId))
}

function localHomeId(bot: Bot): string | undefined {
  const scope = bot.projectGroupScope
  return typeof scope === 'object' &&
    scope &&
    (!scope.executionHostId || scope.executionHostId === LOCAL_EXECUTION_HOST_ID)
    ? scope.groupId
    : undefined
}

function describeTeamRecovery(
  runtime: OrcaRuntimeService,
  receipt: PendingBotTeamReceipt
): BotTeamRecoveryDetails {
  const { id, draft } = receipt.submission
  const saved = runtime.bots.list()
  const group = runtimeBotGroups(runtime).store.get(id, true)
  const placements: BotTeamRecoveryDetails['placements'] = []
  const savedBotNames: string[] = []
  for (const member of draft.members) {
    const bot = savedMember(saved, id, member.id)
    if (bot) {
      savedBotNames.push(bot.name)
    }
    for (const field of ['home', 'sidebar'] as const) {
      const previous = field === 'home' ? member.homeTarget : member.sidebarTarget
      const current = previous && botTeamTarget(runtime, previous.id)
      if (previous && JSON.stringify(previous) !== JSON.stringify(current)) {
        placements.push({
          roleId: member.id,
          field,
          name: bot?.name ?? member.name,
          previous,
          current: current ?? null
        })
      }
    }
  }
  return {
    name: group?.name ?? draft.name,
    target: botTeamTarget(runtime, draft.projectGroupId),
    savedBotNames,
    groupSaved: Boolean(group),
    placements
  }
}

function applyPlacement(
  member: BotTeamMemberDraft,
  { field, target }: BotTeamRecoveryPlacement
): BotTeamMemberDraft {
  return {
    ...member,
    preferences: { ...member.preferences, [field]: target ? 'choose' : 'none' },
    ...(field === 'home'
      ? { homeTarget: target ?? undefined }
      : { sidebarTarget: target ?? undefined })
  }
}

export async function prepareTeamRecovery(
  runtime: OrcaRuntimeService,
  receipt: PendingBotTeamReceipt,
  { id, placements }: BotTeamRecoverySelection,
  secret: Buffer
): Promise<{
  key: string
  draft: BotTeamDraft
  target: BotTeamTarget
  retainedBots: NonNullable<PendingBotTeamReceipt['retainedBots']>
}> {
  const before = describeTeamRecovery(runtime, receipt)
  if (!before.target) {
    throw new InvalidArgumentError(
      'The team’s project group is unavailable. Stop this deployment to keep the saved Bots.'
    )
  }
  const target = before.target
  if (
    placements.length !== before.placements.length ||
    before.placements.some(
      (entry) =>
        placements.filter(({ roleId, field }) => entry.roleId === roleId && entry.field === field)
          .length !== 1
    )
  ) {
    throw new InvalidArgumentError('The affected project groups changed. List the targets again.')
  }
  const saved = runtime.bots.list()
  const retainedBots: NonNullable<PendingBotTeamReceipt['retainedBots']> = []
  const draft = {
    ...receipt.submission.draft,
    members: receipt.submission.draft.members.map((member) => {
      const bot = savedMember(saved, id, member.id)
      const previous = receipt.retainedBots?.find((entry) => entry.botId === bot?.id)
      if (bot) {
        const scope = localHomeId(bot)
        const homeWas =
          scope === member.homeTarget?.id || scope === previous?.homeWas ? scope : undefined
        retainedBots.push({ roleId: member.id, botId: bot.id, homeWas })
      }
      return placements.filter(({ roleId }) => member.id === roleId).reduce(applyPlacement, member)
    })
  }
  await validateBotTeamDraft(runtime, draft)
  assertBotTeamTarget(runtime, target)
  assertMemberProjectTargets(runtime, draft)
  const key = createHmac('sha256', secret)
    .update(JSON.stringify([receipt, target, draft, retainedBots, before.savedBotNames]))
    .digest('hex')
  return { key, draft, target, retainedBots }
}

export async function restoreRecoveredHomes(
  runtime: OrcaRuntimeService,
  receipt: PendingBotTeamReceipt,
  requireTargets: () => void
): Promise<void> {
  const { id, draft } = receipt.submission
  for (const saved of receipt.retainedBots ?? []) {
    const member = draft.members.find(({ id }) => id === saved.roleId)
    if (!member) {
      throw new InvalidArgumentError('The saved team members changed. Review the deployment again.')
    }
    const next = member.homeTarget?.id
    if (!saved.homeWas || saved.homeWas === next) {
      continue
    }
    await runtime.bots.setReviewedHomeProject(saved.botId, (bot) => {
      requireTargets()
      if (!presetTeamMemberMatches(bot, id, saved.roleId)) {
        throw new InvalidArgumentError(
          'The saved team members changed. Review the deployment again.'
        )
      }
      if (localHomeId(bot) !== saved.homeWas) {
        return undefined
      }
      return next ? { groupId: next, executionHostId: LOCAL_EXECUTION_HOST_ID } : null
    })
  }
}

export function teamRecoveryDetails(runtime: OrcaRuntimeService, id: string) {
  return runKeyedSerializedOperation(teamDeploymentHost(runtime).queue, 'deploy', async () => {
    const receipt = await readBotTeamReceipt(id)
    return receipt?.state === 'pending' ? describeTeamRecovery(runtime, receipt) : null
  })
}

export function reviewTeamRecovery(
  runtime: OrcaRuntimeService,
  selection: BotTeamRecoverySelection
) {
  const host = teamDeploymentHost(runtime)
  return runKeyedSerializedOperation(host.queue, 'deploy', async () => {
    runtime.bots.assertEnabled()
    const receipt = await readBotTeamReceipt(selection.id)
    if (receipt?.state !== 'pending') {
      throw new InvalidArgumentError('This deployment is no longer waiting for review.')
    }
    const review = await prepareTeamRecovery(runtime, receipt, selection, host.secret)
    return {
      key: review.key,
      target: review.target,
      draft: review.draft,
      permissions: receipt.permissions
    }
  })
}

export function stopTeamDeployment(runtime: OrcaRuntimeService, id: string) {
  return runKeyedSerializedOperation(teamDeploymentHost(runtime).queue, 'deploy', async () => {
    const receipt = await readBotTeamReceipt(id)
    if (receipt?.state === 'pending') {
      await writeBotTeamReceipt(id, { state: 'abandoned' })
    } else if (receipt?.state !== 'abandoned') {
      throw new InvalidArgumentError('This deployment is no longer pending.')
    }
    return { stopped: true }
  })
}
