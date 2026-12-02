import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { BotGroup } from '../../shared/bots/bot-group'
import { restoreCommittedTeam, savedDeployment } from './bot-team-committed'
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
import { readBotTeamReceipt, writeBotTeamReceipt } from './bot-team-deployment-store'
import {
  assertMemberProjectTargets,
  botTeamPermissions,
  validateBotTeamDraft
} from './bot-team-review'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'
import { assertPortableTeamAutomations, createPausedTeamAutomations } from './bot-team-automations'
import {
  createDeploymentMembers,
  assertDeploymentMembers,
  persistSidebarProjects,
  sidebarAssignmentsForDeployment
} from './bot-team-deployment-members'

type TeamHost = { secret: Buffer; queue: Map<string, Promise<void>> }
const hosts = new WeakMap<OrcaRuntimeService, TeamHost>()

function teamHost(runtime: OrcaRuntimeService): TeamHost {
  let host = hosts.get(runtime)
  if (!host) {
    host = { secret: randomBytes(32), queue: new Map() }
    hosts.set(runtime, host)
  }
  return host
}

function reviewKey(
  host: TeamHost,
  target: BotTeamTarget,
  draft: BotTeamDraft,
  permissions?: BotTeamReview['permissions']
): string {
  return createHmac('sha256', host.secret)
    .update(JSON.stringify(permissions ? [target, draft, permissions] : [target, draft]))
    .digest('hex')
}

function fingerprint(submission: BotTeamDeploy): string {
  return createHash('sha256').update(JSON.stringify(submission)).digest('hex')
}

function checkNames(runtime: OrcaRuntimeService, draft: BotTeamDraft, deploymentId?: string): void {
  const bots = runtime.bots.list()
  for (const member of draft.members) {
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
    key: reviewKey(teamHost(runtime), target, draft, permissions),
    target,
    draft,
    permissions
  }
}

export function hasBotTeamDeployment(runtime: OrcaRuntimeService, id: string): Promise<boolean> {
  return runKeyedSerializedOperation(
    teamHost(runtime).queue,
    'deploy',
    async () => (await readBotTeamReceipt(id)) !== null
  )
}

export function deployBotTeam(
  runtime: OrcaRuntimeService,
  submission: BotTeamDeploy | { id: string }
): Promise<BotTeamDeployment> {
  const host = teamHost(runtime)
  // All deployments on one host share the bot name namespace.
  return runKeyedSerializedOperation<BotTeamDeployment>(host.queue, 'deploy', async () => {
    runtime.bots.assertEnabled()
    const { id } = submission
    const groups = runtimeBotGroups(runtime)
    const receipt = await readBotTeamReceipt(id)
    const existingFingerprint =
      receipt?.state === 'complete'
        ? receipt.fingerprint
        : receipt && fingerprint(receipt.submission)
    if (
      existingFingerprint &&
      'draft' in submission &&
      fingerprint(submission) !== existingFingerprint
    ) {
      throw new InvalidArgumentError('Retry this deployment with its original review.')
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
    if (receipt?.state === 'pending') {
      const { members, automations } = receipt.submission.draft
      assertPortableTeamAutomations(members, automations)
    }
    const existingGroup = groups.store.get(id, true)
    if (existingGroup) {
      const saved = existingGroup.presetDeployment
      if (
        !saved ||
        !receipt ||
        !existingFingerprint ||
        existingGroup.projectGroupId !== receipt.submission.draft.projectGroupId
      ) {
        throw new InvalidArgumentError('That group identity is already in use.')
      }
      if (
        !receipt.target &&
        (receipt.projectCreatedAt === undefined ||
          botTeamTarget(runtime, existingGroup.projectGroupId)?.createdAt !==
            receipt.projectCreatedAt)
      ) {
        throw new InvalidArgumentError('The reviewed project group changed. Review the team again.')
      }
      const result = await restoreCommittedTeam(
        runtime,
        existingGroup,
        existingFingerprint,
        saved.botIds,
        receipt.target
      )
      assertMemberProjectTargets(runtime, receipt.submission.draft)
      await createPausedTeamAutomations(runtime, id, receipt.submission.draft, result.bots, () => {
        if (receipt.target) {
          assertBotTeamTarget(runtime, receipt.target)
        }
        assertMemberProjectTargets(runtime, receipt.submission.draft)
      })
      await persistSidebarProjects(runtime, receipt.submission.draft, saved.botIds)
      if (receipt.target) {
        assertBotTeamTarget(runtime, receipt.target)
      }
      assertMemberProjectTargets(runtime, receipt.submission.draft)
      await writeBotTeamReceipt(id, {
        state: 'complete',
        ...saved,
        single: false,
        target: receipt.target
      })
      return result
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
    checkNames(runtime, draft, id)
    checkGroupName(runtime, draft)
    const single = isSingleBotDeployment(draft.preset)
    const createdSingle =
      draft.preset === 'single' &&
      !runtime.bots.list().some((bot) => presetTeamMemberMatches(bot, id, draft.members[0].id))
    const bots = await createDeploymentMembers(runtime, draft, id, requireTarget, plan.permissions)
    const botIds = bots.map((bot) => bot.id)
    const assertCurrent = (): void => {
      runtime.bots.assertEnabled()
      requireTarget()
      assertDeploymentMembers(runtime, draft, id, botIds, plan.permissions)
      if (groups.store.get(id, true)) {
        throw new InvalidArgumentError('That group identity is already in use.')
      }
      checkGroupName(runtime, draft)
    }
    const presetDeployment = {
      fingerprint: fingerprint(reviewed),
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
    await createPausedTeamAutomations(runtime, id, draft, bots, requireTarget)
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
