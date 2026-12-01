import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import type { BotGroup } from '../../shared/bots/bot-group'
import {
  presetTeamMemberMatches,
  teamMemberSoul,
  type BotTeamDeploy,
  type BotTeamDeployment,
  type BotTeamDraft,
  type BotTeamReview
} from '../../shared/bots/bot-team-deployment'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../shared/execution-host/execution-host'
import type { ProjectGroup } from '../../shared/project/groups/project-group-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { createBotGroup } from './bot-group-membership'
import { runtimeBotGroups } from './bot-group-runtime'
import { readBotTeamReceipt, writeBotTeamReceipt } from './bot-team-deployment-store'
import { validateBotTeamDraft } from './bot-team-review'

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

function projectOnHost(runtime: OrcaRuntimeService, id: string): ProjectGroup {
  const project = runtime
    .listVisibleProjectGroups()
    .find((group) => group.id === id && getRepoExecutionHostId(group) === LOCAL_EXECUTION_HOST_ID)
  if (!project) {
    throw new InvalidArgumentError('Choose an available project group on this computer.')
  }
  return project
}

function reviewKey(host: TeamHost, project: ProjectGroup, draft: BotTeamDraft): string {
  return createHmac('sha256', host.secret)
    .update(
      JSON.stringify([project.id, project.name, project.createdAt, projectPath(project), draft])
    )
    .digest('hex')
}

function projectPath(project: ProjectGroup): string | undefined {
  return project.parentPath ?? project.defaultWorkingDirectory ?? undefined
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
    draft.preset !== 'single' &&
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
  const project = projectOnHost(runtime, draft.projectGroupId)
  await validateBotTeamDraft(runtime, draft)
  checkNames(runtime, draft)
  checkGroupName(runtime, draft)
  const sameName = runtime
    .listVisibleProjectGroups()
    .filter(
      (group) =>
        group.name === project.name && getRepoExecutionHostId(group) === LOCAL_EXECUTION_HOST_ID
    )
    .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
  return {
    key: reviewKey(teamHost(runtime), project, draft),
    projectName: project.name,
    projectPath: projectPath(project),
    ...(sameName.length > 1
      ? { projectNumber: sameName.findIndex((group) => group.id === project.id) + 1 }
      : {}),
    computer: runtime.readMachineName(),
    draft
  }
}

export function hasBotTeamDeployment(runtime: OrcaRuntimeService, id: string): Promise<boolean> {
  return runKeyedSerializedOperation(
    teamHost(runtime).queue,
    'deploy',
    async () => (await readBotTeamReceipt(id)) !== null
  )
}

function savedDeployment(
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

export function deployBotTeam(
  runtime: OrcaRuntimeService,
  submission: BotTeamDeploy | { id: string }
): Promise<BotTeamDeployment> {
  const host = teamHost(runtime)
  // All deployments on one host share the bot name namespace.
  return runKeyedSerializedOperation(host.queue, 'deploy', async () => {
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
      return savedDeployment(runtime, receipt.single ? null : groups.store.get(id), receipt.botIds)
    }
    const existingGroup = groups.store.get(id, true)
    if (existingGroup) {
      const saved = existingGroup.presetDeployment
      if (!saved || !existingFingerprint || saved.fingerprint !== existingFingerprint) {
        throw new InvalidArgumentError('That group identity is already in use.')
      }
      // The room was saved before the receipt could be compacted.
      await writeBotTeamReceipt(id, { state: 'complete', ...saved, single: false })
      return savedDeployment(runtime, existingGroup, saved.botIds)
    }
    let plan = receipt
    if (!plan) {
      if (!('draft' in submission)) {
        throw new InvalidArgumentError(
          'This computer did not receive the deployment. Review the team again.'
        )
      }
      const { draft } = submission
      const project = projectOnHost(runtime, draft.projectGroupId)
      if (submission.reviewKey !== reviewKey(host, project, draft)) {
        throw new InvalidArgumentError(
          'The review is out of date on this computer. Review the team again.'
        )
      }
      await validateBotTeamDraft(runtime, draft)
      checkNames(runtime, draft)
      checkGroupName(runtime, draft)
      plan = { state: 'pending', submission, projectCreatedAt: project.createdAt }
      await writeBotTeamReceipt(id, plan)
    } else {
      await validateBotTeamDraft(runtime, plan.submission.draft)
    }

    const { submission: reviewed, projectCreatedAt } = plan
    const { draft } = reviewed
    const requireTarget = (): void => {
      if (projectOnHost(runtime, draft.projectGroupId).createdAt !== projectCreatedAt) {
        throw new InvalidArgumentError('The reviewed project group has been replaced.')
      }
    }
    requireTarget()
    checkNames(runtime, draft, id)
    checkGroupName(runtime, draft)
    const bots: Bot[] = []
    for (const member of draft.members) {
      bots.push(
        await runtime.bots.create(
          { name: member.name, agent: member.agent, launch: member.launch, permissionMode: 'ask' },
          {
            presetTeam: { deploymentId: id, roleId: member.id, tools: member.tools },
            soul: teamMemberSoul(member)
          }
        )
      )
    }
    const assertCurrent = (): void => {
      runtime.bots.assertEnabled()
      requireTarget()
      const saved = runtime.bots.list()
      for (const [index, member] of draft.members.entries()) {
        const bot = saved.find((entry) => entry.id === bots[index].id)
        if (
          !bot ||
          !presetTeamMemberMatches(bot, id, member.id) ||
          bot.name !== member.name ||
          bot.agent !== member.agent ||
          bot.presetTeam?.tools !== member.tools ||
          bot.permissionMode !== 'ask' ||
          JSON.stringify(bot.launch) !== JSON.stringify(member.launch)
        ) {
          throw new InvalidArgumentError(
            `The saved role “${member.name}” changed before deployment completed.`
          )
        }
      }
      if (groups.store.get(id, true)) {
        throw new InvalidArgumentError('That group identity is already in use.')
      }
    }
    const presetDeployment = {
      fingerprint: fingerprint(reviewed),
      botIds: bots.map((bot) => bot.id)
    }
    let group: BotGroup | null = null
    if (draft.preset === 'single') {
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
    await writeBotTeamReceipt(id, {
      state: 'complete',
      ...presetDeployment,
      single: group === null
    })
    return { group, bots }
  })
}
