import { SMART_SKILLS_RESELECT } from '../../../../shared/bots/bot-smart-skills'
import { resolveSmartBotSkills } from '../../../bots/bot-smart-skill-catalog'
import { botLinkedSkillsFolder, linkedSkillProjects } from '../../../bots/bot-skill-projects'
import { createHash } from 'node:crypto'
import type { Bot } from '../../../../shared/bot-types'
import { botFirstKickoff } from '../../../../shared/bots/bot-import'
import { botTemplate } from '../../../../shared/bots/bot-templates'
import { runKeyedSerializedOperation } from '../../../../shared/concurrency/keyed-serialized-operations'
import type { BotCreateParams } from '../../../../shared/rpc-contract/bots-params'
import { requireStructuredHost, runtimeBotChats } from '../../../bots/bot-chat-session'
import { botKickoffFingerprint } from '../../../bots/bot-kickoff-retry'
import { botTemplateCreation } from '../../../bots/bot-template-create'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { InvalidArgumentError } from '../core'
import { botShareCreateDeps } from './bots-share-create-deps'

const creations = new Map<string, Promise<void>>()
const kickoffs = new Set<string>()

export function createSmartBot(
  runtime: OrcaRuntimeService,
  input: BotCreateParams & { smart: NonNullable<BotCreateParams['smart']> }
): Promise<Bot> {
  const { requestId } = input.smart
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex')
  return runKeyedSerializedOperation(creations, requestId, async () => {
    const existing = runtime.bots.list().find((bot) => bot.smartCreation?.requestId === requestId)
    if (existing && existing.smartCreation?.fingerprint !== fingerprint) {
      throw new InvalidArgumentError('Retry Smart creation with the original settings.')
    }
    if (existing?.smartCreation?.ready) {
      // A write can throw after mutating the in-memory store. Flush before returning the receipt.
      const bot = await confirmSmartCreation(runtime, existing)
      startSmartKickoff(runtime, bot)
      return bot
    }
    const template = input.fromTemplate && botTemplate(input.fromTemplate.id)
    if (input.fromTemplate && !template) {
      throw new InvalidArgumentError('This host does not have the selected template.')
    }
    const packagePlan = input.fromTemplate
      ? botTemplateCreation(botShareCreateDeps(runtime), {
          ...input,
          fromTemplate: input.fromTemplate
        })
      : undefined
    const selected =
      !existing && input.smart.skills?.length
        ? await resolveSmartBotSkills(runtime, input.smart.skills, input.agent)
        : undefined
    if (selected?.rejected.length) {
      throw new InvalidArgumentError(
        `${SMART_SKILLS_RESELECT}: ${selected.rejected.map(({ skillId }) => skillId).join(', ')}`
      )
    }
    const bot =
      existing ??
      (await runtime.bots.create(packagePlan?.params ?? input, {
        ...packagePlan?.origin,
        ...(selected?.resolved.length ? { smartSkills: selected.resolved } : {}),
        smartCreation: { requestId, fingerprint, ready: false }
      }))
    await packagePlan?.finish(bot)
    if (bot.smartSkills?.length) {
      await linkedSkillProjects(
        bot,
        runtime.listRepos(),
        botLinkedSkillsFolder(bot.id),
        undefined,
        true
      )
    }
    const ready = await confirmSmartCreation(runtime, bot)
    startSmartKickoff(runtime, ready)
    return ready
  })
}

function confirmSmartCreation(runtime: OrcaRuntimeService, bot: Bot): Promise<Bot> {
  if (!bot.smartCreation) {
    throw new Error('Missing Smart creation receipt.')
  }
  return runtime.bots.update(bot.id, { smartCreation: { ...bot.smartCreation, ready: true } })
}

function startSmartKickoff(runtime: OrcaRuntimeService, bot: Bot): void {
  if (!bot.firstRun || kickoffs.has(bot.id)) {
    return
  }
  kickoffs.add(bot.id)
  const run = async (): Promise<void> => {
    const kickoff = botFirstKickoff(bot)
    if (bot.chatSessionId) {
      const host = await requireStructuredHost(runtime)
      const fingerprint = botKickoffFingerprint(bot.chatSessionId, kickoff)
      const sends = await host
        .journalReads(bot.chatSessionId)
        .then((reads) => reads.sendFingerprints())
      if (sends.some((entry) => entry.fingerprint === fingerprint)) {
        return
      }
    }
    await runtimeBotChats(runtime).sendToChat(bot.id, 'owner', kickoff, 'bot-created')
  }
  void run()
    .catch((error: unknown) => console.warn('[bots] first-run kickoff failed:', error))
    .finally(() => kickoffs.delete(bot.id))
}
