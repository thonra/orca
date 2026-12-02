import { createHmac } from 'node:crypto'
import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { BotGroup } from '../../shared/bots/bot-group'
import type { BotTeamRecoveryConfirmation } from '../../shared/bots/bot-team-deployment-recovery'
import { finishSavedTeam, restoreCommittedTeam, savedDeployment } from './bot-team-committed'
import {
  presetTeamMemberMatches,
  isSingleBotDeployment,
  type BotTeamDeploy,
  type BotTeamDeployment,
  type BotTeamDraft,
  type BotTeamReview
} from '../../shared/bots/bot-team-deployment'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { createBotGroup } from './bot-group-membership'
import { runtimeBotGroups } from './bot-group-runtime'
import {
  botTeamSubmissionFingerprint,
  readBotTeamReceipt,
  writeBotTeamReceipt
} from './bot-team-deployment-store'
import { prepareTeamRecovery, restoreRecoveredHomes } from './bot-team-deployment-recovery'
import { teamDeploymentHost, type TeamDeploymentHost } from './bot-team-deployment-host'
import {
  assertMemberProjectTargets,
  botTeamPermissions,
  validateBotTeamDraft
} from './bot-team-review'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'
import {
  createDeploymentMembers,
  assertDeploymentMembers,
  assertDurableTeamRevision,
  durableDeploymentBots,
  persistSidebarProjects,
  sidebarAssignmentsForDeployment
} from './bot-team-deployment-members'

function reviewKey(
  host: TeamDeploymentHost,
  target: BotTeamTarget,
  draft: BotTeamDraft,
  permissions?: BotTeamReview['permissions']
): string {
  return createHmac('sha256', host.secret)
    .update(JSON.stringify(permissions ? [target, draft, permissions] : [target, draft]))
    .digest('hex')
}

function checkNames(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft,
  deploymentId?: string,
  retainedBots?: ReadonlyMap<string, string>
): void {
  const bots = runtime.bots.list()
  for (const member of draft.members) {
    if (retainedBots?.has(member.id)) {
      continue
    }
    const match = bots.find((bot) => bot.name.toLowerCase() === member.name.toLowerCase())
    if (match && (!deploymentId || !presetTeamMemberMatches(match, deploymentId, member.id))) {
      throw new InvalidArgumentError(
        `A bot named “${member.name}” already exists on this computer.`
      )
    }
  }
}

function checkGroupName(runtime: OrcaRuntimeService, draft: BotTeamDraft): void {
  if (
    !isSingleBotDeployment(draft.preset) &&
    runtimeBotGroups(runtime)
      .store.list()
      .some(
        (group) =>
          group.projectGroupId === draft.projectGroupId &&
          group.name.toLowerCase() === draft.name.toLowerCase()
      )
  ) {
    throw new InvalidArgumentError(
      `This project group already has a bot group named “${draft.name}”.`
    )
  }
}

export async function reviewBotTeam(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft
): Promise<BotTeamReview> {
  runtime.bots.assertEnabled()
  const target = botTeamTarget(runtime, draft.projectGroupId)
  if (!target) {
    throw new InvalidArgumentError('Choose an available project group on this computer.')
  }
  await validateBotTeamDraft(runtime, draft)
  assertBotTeamTarget(runtime, target)
  assertMemberProjectTargets(runtime, draft)
  checkNames(runtime, draft)
  checkGroupName(runtime, draft)
  const permissions = botTeamPermissions(runtime, draft)
  return {
    key: reviewKey(teamDeploymentHost(runtime), target, draft, permissions),
    target,
    draft,
    permissions
  }
}

export function hasBotTeamDeployment(runtime: OrcaRuntimeService, id: string): Promise<boolean> {
  return runKeyedSerializedOperation(teamDeploymentHost(runtime).queue, 'deploy', async () => {
    const receipt = await readBotTeamReceipt(id)
    return receipt !== null && receipt.state !== 'abandoned'
  })
}

export function deployBotTeam(
  runtime: OrcaRuntimeService,
  submission: BotTeamDeploy | { id: string },
  recovery?: BotTeamRecoveryConfirmation
): Promise<BotTeamDeployment> {
  const host = teamDeploymentHost(runtime)
  // All deployments on one host share the bot name namespace.
  return runKeyedSerializedOperation<BotTeamDeployment>(host.queue, 'deploy', async () => {
    runtime.bots.assertEnabled()
    const { id } = submission
    const groups = runtimeBotGroups(runtime)
    let receipt = await readBotTeamReceipt(id)
    if (receipt?.state === 'abandoned') {
      throw new InvalidArgumentError(
        'This deployment was stopped. Any Bots already saved were kept.'
      )
    }
    const existingFingerprint =
      receipt?.state === 'complete'
        ? receipt.fingerprint
        : receipt &&
          (receipt.originalFingerprint ?? botTeamSubmissionFingerprint(receipt.submission))
    if (
      existingFingerprint &&
      'draft' in submission &&
      botTeamSubmissionFingerprint(submission) !== existingFingerprint
    ) {
      throw new InvalidArgumentError('Retry this deployment with its original review.')
    }
    if (receipt?.state === 'pending' && !recovery) {
      await assertDurableTeamRevision(runtime, id)
    }
    if (recovery && receipt?.state !== 'complete') {
      if (!receipt || !existingFingerprint) {
        throw new InvalidArgumentError('This deployment is no longer waiting for review.')
      }
      const review = await prepareTeamRecovery(runtime, receipt, recovery, host.secret)
      if (recovery.key !== review.key) {
        throw new InvalidArgumentError('The recovery review changed. Review the targets again.')
      }
      const retained = new Map(review.retainedBots.map(({ roleId, botId }) => [roleId, botId]))
      checkNames(runtime, review.draft, id, retained)
      if (!groups.store.get(id, true)) {
        checkGroupName(runtime, review.draft)
      }
      receipt = {
        ...receipt,
        target: review.target,
        originalFingerprint: existingFingerprint,
        retainedBots: review.retainedBots,
        submission: { ...receipt.submission, draft: review.draft }
      }
      await writeBotTeamReceipt(id, receipt)
    }
    if (receipt?.state === 'complete') {
      if (receipt.target) {
        assertBotTeamTarget(runtime, receipt.target)
      }
      return receipt.single
        ? savedDeployment(runtime, null, receipt.botIds)
        : restoreCommittedTeam(
            runtime,
            groups.store.get(id),
            receipt.fingerprint,
            receipt.botIds,
            receipt.target
          )
    }
    const existingGroup = groups.store.get(id, true)
    if (existingGroup) {
      if (!receipt || !existingFingerprint) {
        throw new InvalidArgumentError('That group identity is already in use.')
      }
      return finishSavedTeam(runtime, existingGroup, receipt, existingFingerprint)
    }
    let plan = receipt
    if (!plan) {
      if (!('draft' in submission)) {
        throw new InvalidArgumentError(
          'This computer did not receive the deployment. Review the team again.'
        )
      }
      const { draft } = submission
      const target = botTeamTarget(runtime, draft.projectGroupId)
      if (!target) {
        throw new InvalidArgumentError(
          'The review is out of date on this computer. Review the team again.'
        )
      }
      await validateBotTeamDraft(runtime, draft)
      assertBotTeamTarget(runtime, target)
      assertMemberProjectTargets(runtime, draft)
      const permissions = botTeamPermissions(runtime, draft)
      if (submission.reviewKey !== reviewKey(host, target, draft, permissions)) {
        throw new InvalidArgumentError(
          'The review is out of date on this computer. Review the team again.'
        )
      }
      checkNames(runtime, draft)
      checkGroupName(runtime, draft)
      plan = { state: 'pending', submission, target, permissions }
      await writeBotTeamReceipt(id, plan)
    } else {
      if (!plan.target) {
        throw new InvalidArgumentError('The saved deployment needs a new review on this computer.')
      }
      assertBotTeamTarget(runtime, plan.target)
      await validateBotTeamDraft(runtime, plan.submission.draft)
    }

    const { submission: reviewed, target } = plan
    const { draft } = reviewed
    if (!target || target.id !== draft.projectGroupId) {
      throw new InvalidArgumentError('The saved deployment needs a new review on this computer.')
    }
    const requireTarget = (): void => {
      assertBotTeamTarget(runtime, target)
      assertMemberProjectTargets(runtime, draft)
    }
    requireTarget()
    const retained = new Map(plan.retainedBots?.map(({ roleId, botId }) => [roleId, botId]))
    checkNames(runtime, draft, id, retained)
    checkGroupName(runtime, draft)
    await restoreRecoveredHomes(runtime, plan, requireTarget)
    const single = isSingleBotDeployment(draft.preset)
    const createdSingle =
      draft.preset === 'single' &&
      !durableDeploymentBots(runtime).some((bot) =>
        presetTeamMemberMatches(bot, id, draft.members[0].id)
      )
    const bots = await createDeploymentMembers(
      runtime,
      draft,
      id,
      requireTarget,
      plan.permissions,
      retained
    )
    const botIds = bots.map((bot) => bot.id)
    const assertCurrent = (): void => {
      runtime.bots.assertEnabled()
      requireTarget()
      assertDeploymentMembers(runtime, draft, id, botIds, plan.permissions, retained)
      if (groups.store.get(id, true)) {
        throw new InvalidArgumentError('That group identity is already in use.')
      }
      checkGroupName(runtime, draft)
    }
    const presetDeployment = {
      fingerprint: plan.originalFingerprint ?? botTeamSubmissionFingerprint(reviewed),
      botIds
    }
    let group: BotGroup | null = null
    if (single) {
      assertCurrent()
    } else {
      group = await createBotGroup(
        groups,
        { name: draft.name, botIds: presetDeployment.botIds },
        {
          id,
          projectGroupId: draft.projectGroupId,
          presetDeployment,
          assertCurrent
        }
      )
    }
    requireTarget()
    await persistSidebarProjects(runtime, draft, presetDeployment.botIds)
    requireTarget()
    await writeBotTeamReceipt(id, {
      state: 'complete',
      ...presetDeployment,
      single,
      target
    })
    return {
      group,
      bots,
      ...(createdSingle ? { createdSingle: true } : {})
    }
  }).then((result) => sidebarAssignmentsForDeployment(runtime, result))
}
