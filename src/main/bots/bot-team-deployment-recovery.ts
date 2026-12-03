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
  BotTeamRecoveryProgress,
  BotTeamRecoveryReview,
  BotTeamRecoverySelection
} from '../../shared/bots/bot-team-deployment-recovery'
import type { BotTeamTarget } from '../../shared/bots/bot-team-target'
import type { BotTeamSkillLinkReview } from '../../shared/bots/bot-team-assets'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import {
  botTeamSubmissionFingerprint,
  readBotTeamReceipt,
  writeBotTeamReceipt,
  type PendingBotTeamReceipt
} from './bot-team-deployment-store'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { teamDeploymentHost } from './bot-team-deployment-host'
import { runtimeBotGroups } from './bot-group-runtime'
import { assertBotTeamTarget, botTeamTarget } from './bot-team-target'
import { assertMemberProjectTargets, validateBotTeamDraft } from './bot-team-review'
import { assertPortableTeamText } from './bot-team-portable-text'
import {
  recoveredSkillSources,
  teamSkillRevisions,
  type ReviewedTeamSkills,
  type TeamSkillRevisions
} from './bot-team-reviewed-skills'
import { sanitizeStoredTeamWebhookConditions } from './bot-team-webhook-conditions'
import {
  assertDurableTeamRevision,
  durableDeploymentBots,
  unverifiedTeamPersistence
} from './bot-team-deployment-members'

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

function recoveryName(name: string, fallback: string): string {
  try {
    assertPortableTeamText(name)
    return name
  } catch {
    return fallback
  }
}

function readRecoveryReceipt(id: string) {
  return readBotTeamReceipt(id).catch(() => {
    throw new InvalidArgumentError('The saved team deployment could not be read.')
  })
}

function describeTeamRecovery(
  runtime: OrcaRuntimeService,
  receipt: PendingBotTeamReceipt,
  saved = durableDeploymentBots(runtime),
  automations = sanitizeStoredTeamWebhookConditions(receipt.submission.draft.automations)
): BotTeamRecoveryDetails {
  const { id, draft } = receipt.submission
  const group = runtimeBotGroups(runtime).store.get(id, true)
  const deployed = group?.presetDeployment
  const fingerprint =
    receipt.originalFingerprint ?? botTeamSubmissionFingerprint(receipt.submission)
  const groupSaved =
    deployed?.fingerprint === fingerprint &&
    draft.members.length === deployed.botIds.length &&
    draft.members.every(
      ({ id: roleId }, index) => savedMember(saved, id, roleId)?.id === deployed.botIds[index]
    )
  const placements: BotTeamRecoveryDetails['placements'] = []
  const members: BotTeamRecoveryProgress['members'] = []
  for (const [memberIndex, member] of draft.members.entries()) {
    const bot = savedMember(saved, id, member.id)
    const name = recoveryName(bot?.name ?? member.name, 'Bot')
    members.push({ name, state: bot ? 'saved' : 'pending' })
    for (const field of ['home', 'sidebar'] as const) {
      const previous = field === 'home' ? member.homeTarget : member.sidebarTarget
      const current = previous && botTeamTarget(runtime, previous.id)
      if (previous && JSON.stringify(previous) !== JSON.stringify(current)) {
        placements.push({
          memberIndex,
          field,
          name,
          previousName: recoveryName(previous.name, 'Project Group'),
          currentTargetId: current?.id ?? null
        })
      }
    }
  }
  const target = botTeamTarget(runtime, draft.projectGroupId)
  return {
    name: recoveryName(groupSaved && group ? group.name : draft.name, 'Bot team'),
    members,
    groupSaved,
    ...(automations?.some((rule) => rule.events?.some((event) => event.requiresConditionSetup))
      ? { requiresAutomationConditionSetup: true as const }
      : {}),
    targetName: target ? recoveryName(target.name, 'Project Group') : null,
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
  progress: BotTeamRecoveryProgress
  retainedBots: NonNullable<PendingBotTeamReceipt['retainedBots']>
  skills: ReviewedTeamSkills
  skillLinks: BotTeamSkillLinkReview[]
  skillRevisions?: TeamSkillRevisions
}> {
  await assertDurableTeamRevision(runtime, id)
  const saved = durableDeploymentBots(runtime)
  const automations = sanitizeStoredTeamWebhookConditions(receipt.submission.draft.automations)
  const {
    placements: changed,
    targetName: _targetName,
    ...progress
  } = describeTeamRecovery(runtime, receipt, saved, automations)
  const target = botTeamTarget(runtime, receipt.submission.draft.projectGroupId)
  if (!target) {
    throw new InvalidArgumentError(
      'The team’s project group is unavailable. Stop this deployment to keep the saved Bots.'
    )
  }
  if (
    placements.length !== changed.length ||
    changed.some(
      (entry) =>
        placements.filter(
          ({ memberIndex, field }) => entry.memberIndex === memberIndex && entry.field === field
        ).length !== 1
    )
  ) {
    throw new InvalidArgumentError('The affected project groups changed. List the targets again.')
  }
  const retainedBots: NonNullable<PendingBotTeamReceipt['retainedBots']> = []
  const draft = {
    ...receipt.submission.draft,
    ...(automations ? { automations } : {}),
    members: receipt.submission.draft.members.map((member, index) => {
      const bot = savedMember(saved, id, member.id)
      const previous = receipt.retainedBots?.find((entry) => entry.botId === bot?.id)
      if (bot) {
        const scope = localHomeId(bot)
        const homeWas =
          scope === member.homeTarget?.id || scope === previous?.homeWas ? scope : undefined
        retainedBots.push({ roleId: member.id, botId: bot.id, homeWas })
      }
      return placements
        .filter(({ memberIndex }) => index === memberIndex)
        .reduce(applyPlacement, member)
    })
  }
  const skills = await validateBotTeamDraft(runtime, draft, {
    groupSaved: progress.groupSaved,
    accepted: true
  })
  const skillRevisions = teamSkillRevisions(skills)
  assertBotTeamTarget(runtime, target)
  assertMemberProjectTargets(runtime, draft)
  const key = createHmac('sha256', secret)
    .update(JSON.stringify([receipt, target, draft, retainedBots, progress, skillRevisions]))
    .digest('hex')
  return {
    key,
    draft,
    target,
    retainedBots,
    progress,
    skills,
    skillLinks: recoveredSkillSources(skills, receipt.skillRevisions),
    skillRevisions
  }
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
      if (
        !durableDeploymentBots(runtime).some(
          (entry) => entry.id === bot.id && presetTeamMemberMatches(entry, id, saved.roleId)
        )
      ) {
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
    const receipt = await readRecoveryReceipt(id)
    if (receipt?.state !== 'pending') {
      return null
    }
    await assertDurableTeamRevision(runtime, id)
    return describeTeamRecovery(runtime, receipt)
  })
}

export function reviewTeamRecovery(
  runtime: OrcaRuntimeService,
  selection: BotTeamRecoverySelection
): Promise<BotTeamRecoveryReview> {
  const host = teamDeploymentHost(runtime)
  return runKeyedSerializedOperation(host.queue, 'deploy', async () => {
    runtime.bots.assertEnabled()
    const receipt = await readRecoveryReceipt(selection.id)
    if (receipt?.state !== 'pending') {
      throw new InvalidArgumentError('This deployment is no longer waiting for review.')
    }
    const review = await prepareTeamRecovery(runtime, receipt, selection, host.secret)
    return {
      key: review.key,
      targetName: recoveryName(review.target.name, 'Project Group'),
      progress: review.progress,
      ...(review.skillLinks.length
        ? {
            skillLinks: review.skillLinks.map(({ roleId, ...link }) => {
              const index = review.draft.members.findIndex(({ id }) => id === roleId)
              return { ...link, memberName: review.progress.members[index]?.name ?? 'Bot' }
            })
          }
        : {})
    }
  })
}

export function stopTeamDeployment(runtime: OrcaRuntimeService, id: string) {
  return runKeyedSerializedOperation(teamDeploymentHost(runtime).queue, 'deploy', async () => {
    const receipt = await readRecoveryReceipt(id)
    if (receipt?.state === 'pending') {
      await runtime.bots
        .discardUncommittedPresetTeamBots({
          hostId: LOCAL_EXECUTION_HOST_ID,
          deploymentId: receipt.submission.id
        })
        .catch(() => {
          throw unverifiedTeamPersistence()
        })
      await writeBotTeamReceipt(id, { state: 'abandoned' })
    } else if (receipt?.state !== 'abandoned') {
      throw new InvalidArgumentError('This deployment is no longer pending.')
    }
    return { stopped: true }
  })
}
