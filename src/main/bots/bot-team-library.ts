import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import {
  BotTeamPresetConfigSchema,
  BOT_TEAM_SOUL_LIMIT,
  SavedBotTeamPresetSchema,
  type BotTeamPresetConfig,
  type BotTeamGroupSnapshot,
  type BotTeamPresetMember,
  type SavedBotTeamPreset
} from '../../shared/bots/bot-team-library'
import { botLaunchFromChoices } from '../../shared/bots/bot-launch'
import {
  builtInBotTeamPreset,
  requiresAskTeamRole,
  requiresReplyOnlyTeamRole
} from '../../shared/bots/bot-team-presets'
import { botLookAround } from '../../shared/bots/bot-look-around'
import { botTidyUp } from '../../shared/bots/bot-tidy-up'
import { BOT_PURPOSE_MAX_LENGTH } from '../../shared/bots/bot-proposal'
import { soulDescription } from '../../shared/bot-soul'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { Bot } from '../../shared/bot-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { botHomeFolder, botsRootFolder } from './bot-home'
import { runtimeBotGroups } from './bot-group-runtime'
import { ownPath, within } from './sharing/bot-share-own-path'
import { teamAssetText } from './bot-team-assets'
import {
  snapshotTeamConnections,
  type BotTeamConnectionSnapshot
} from './bot-team-connection-source'
import { normalizeTeamPresentation } from './bot-team-presentation'
import { assertPortableTeamAutomations, snapshotTeamAutomations } from './bot-team-automations'
import { assertPortableTeamLaunch, assertPortableTeamText } from './bot-team-portable-text'
import { sanitizeStoredTeamWebhookConditions } from './bot-team-webhook-conditions'

const libraryWrites = new Map<string, Promise<void>>()

function retainBuiltInRolePolicy(
  id: string | undefined,
  config: BotTeamPresetConfig
): BotTeamPresetConfig {
  const preset = builtInBotTeamPreset(id)
  return {
    ...config,
    members: config.members.map((member) =>
      requiresReplyOnlyTeamRole(preset, member.id)
        ? {
            ...member,
            agent: member.agent ?? 'claude',
            permissionMode: member.permissionMode ?? 'ask',
            tools: 'reply-only'
          }
        : requiresAskTeamRole(preset, member.id)
          ? { ...member, permissionMode: 'ask' }
          : member
    )
  }
}

function loadLibrary(saved: unknown): SavedBotTeamPreset[] {
  if (!Array.isArray(saved)) {
    throw new Error('The saved team preset library could not be read.')
  }
  return saved.map((entry) => {
    const row = SavedBotTeamPresetSchema.parse(entry)
    const config = retainBuiltInRolePolicy(row.id, row.config)
    const automations = sanitizeStoredTeamWebhookConditions(config.automations)
    return {
      ...row,
      config: automations === config.automations ? config : { ...config, automations }
    }
  })
}

export function listBotTeamPresets(store: RuntimeStore): Promise<SavedBotTeamPreset[]> {
  return runKeyedSerializedOperation(libraryWrites, 'library', async () =>
    loadLibrary(store.getBotTeamPresets?.() ?? [])
  )
}

export function changeBotTeamPreset(
  store: RuntimeStore,
  input: { id?: string; revision: string | null; config?: BotTeamPresetConfig }
): Promise<SavedBotTeamPreset[]> {
  return runKeyedSerializedOperation(libraryWrites, 'library', async () => {
    if (!store.getBotTeamPresets || !store.saveBotTeamPresets || !store.flushPendingOrThrowAsync) {
      throw new Error('This profile cannot save team presets.')
    }
    const stored = store.getBotTeamPresets()
    const previous = loadLibrary(stored)
    const current = previous.find(({ id }) => id === input.id)
    if ((current?.revision ?? null) !== input.revision) {
      throw new InvalidArgumentError(
        'This preset changed in another window. Reopen it and try again.'
      )
    }
    const next = previous.filter(({ id }) => id !== input.id)
    if (input.config) {
      const config = retainBuiltInRolePolicy(input.id, input.config)
      assertPortableTeamText(config.name)
      assertPortableTeamAutomations(config.members, config.automations)
      const members = config.members.map((member) => {
        const presentation = normalizeTeamPresentation(member.presentation)
        assertPortableTeamText(
          member.name,
          member.purpose,
          member.soul,
          member.preferences?.lookAround?.focus ?? '',
          presentation?.intro ?? '',
          ...(member.connections?.tools ?? [])
        )
        if (member.tools === 'reply-only' && member.connections) {
          throw new InvalidArgumentError(`Remove connections from reply-only Bot “${member.name}”.`)
        }
        assertPortableTeamLaunch(member.launch)
        if (member.assets) {
          assertPortableTeamText(...teamAssetText(member.assets))
          if (member.tools === 'reply-only' && member.assets.skills?.length) {
            throw new InvalidArgumentError(`Remove the Skills for reply-only Bot “${member.name}”.`)
          }
        }
        if (
          member.launch &&
          JSON.stringify(member.launch) !== JSON.stringify(botLaunchFromChoices(member.launch))
        ) {
          throw new InvalidArgumentError(`Review the launch options for “${member.name}”.`)
        }
        return { ...member, presentation }
      })
      next.push({
        id: input.id ?? randomUUID(),
        revision: randomUUID(),
        config: { ...config, members }
      })
    }
    store.saveBotTeamPresets(next)
    try {
      await store.flushPendingOrThrowAsync({ drainToStableGeneration: false })
    } catch (error) {
      store.saveBotTeamPresets([...stored])
      throw error
    }
    return next
  })
}

async function readSnapshotSoul(bot: Bot, root: string): Promise<string> {
  const path = botHomeFolder(bot)
  const real = await realpath(path)
  if (real !== join(root, bot.folder) || !within(root, real)) {
    throw new InvalidArgumentError('SOUL.md is outside the Bot home.')
  }
  const soulPath = await ownPath({ path, real }, 'SOUL.md')
  if (!soulPath || soulPath === 'linked') {
    throw new InvalidArgumentError('SOUL.md is missing or linked.')
  }
  const file = await open(
    soulPath.own,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const stat = await file.stat()
    const { size } = stat
    if (size > BOT_TEAM_SOUL_LIMIT * 4 || !stat.isFile()) {
      throw new InvalidArgumentError('SOUL.md is too large or is not a file.')
    }
    const buffer = Buffer.alloc(size + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    if (bytesRead !== size) {
      throw new InvalidArgumentError('SOUL.md changed. Open a new snapshot.')
    }
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await file.close()
  }
}

async function snapshotMember(
  bot: Bot,
  root: string,
  sidebarAssigned: boolean
): Promise<{ member: BotTeamPresetMember; mcpChoices?: string[] }> {
  const emptyConnections: BotTeamConnectionSnapshot = {}
  const [source, { requirements: connections, mcpChoices }] = await Promise.all([
    readSnapshotSoul(bot, root),
    bot.presetTeam?.tools === 'reply-only' ? emptyConnections : snapshotTeamConnections(bot, root)
  ])
  const text = source.replace(/\r\n/g, '\n').trim()
  const purpose = soulDescription(text) ?? ''
  const paragraphs = text.replace(/^# [^\n]+\n+/, '').split(/\n\s*\n/)
  const first = paragraphs[0]?.replace(/\s*\n\s*/g, ' ')
  const usePurpose = purpose.length <= BOT_PURPOSE_MAX_LENGTH && first === purpose
  const { every, weekdaysOnly, focus } = botLookAround(bot)
  assertPortableTeamText(bot.name, source, focus, ...(connections?.tools ?? []))
  const launch = bot.launch && botLaunchFromChoices(bot.launch)
  assertPortableTeamLaunch(launch)
  const tidyUp = botTidyUp(bot)
  const member: BotTeamPresetMember = {
    id: randomUUID(),
    name: bot.name,
    purpose: usePurpose ? purpose : '',
    soul: usePurpose ? paragraphs.slice(1).join('\n\n') : text.replace(/^# [^\n]+\n+/, ''),
    agent: bot.agent,
    launch,
    permissionMode: bot.permissionMode,
    connections,
    ...(bot.presetTeam?.tools === 'reply-only' ? { tools: 'reply-only' } : {}),
    preferences: {
      routeWorkersByTaskWorkspace: bot.routeWorkersByTaskWorkspace,
      itemsStale: bot.itemsStale,
      notifications: bot.notifications,
      home: typeof bot.projectGroupScope === 'object' && bot.projectGroupScope ? 'choose' : 'none',
      sidebar: sidebarAssigned ? 'choose' : 'none',
      lookAround: { on: false, every, weekdaysOnly, focus },
      tidyUp: { on: false, every: tidyUp.every }
    }
  }
  return { member, mcpChoices }
}

export async function snapshotBotGroupWithSources(
  runtime: OrcaRuntimeService,
  groupId: string
): Promise<BotTeamGroupSnapshot> {
  const groups = runtimeBotGroups(runtime).store
  const group = groups.get(groupId)
  if (group.remoteMembers?.length) {
    throw new InvalidArgumentError(
      `Open the member’s computer to read its full configuration: ${group.remoteMembers.map(({ name }) => name).join(', ')}.`
    )
  }
  const bots = new Map(runtime.bots.list().map((bot) => [bot.id, bot]))
  const assignments = runtime.requireStore().getUI?.().botProjectGroups?.assignments
  const root = await realpath(botsRootFolder())
  const snapshots = await Promise.all(
    group.members.map(async ({ botId }) => {
      const bot = bots.get(botId)
      if (!bot || bot.hostId !== LOCAL_EXECUTION_HOST_ID) {
        throw new InvalidArgumentError(
          `A member of “${group.name}” is unavailable. Check the group’s members and try again.`
        )
      }
      try {
        const snapshot = await snapshotMember(
          bot,
          root,
          Boolean(assignments?.[`${bot.hostId}\u0000${bot.id}`])
        )
        if (snapshot.member.soul.length > BOT_TEAM_SOUL_LIMIT) {
          throw new InvalidArgumentError('SOUL.md is too large.')
        }
        return snapshot
      } catch (error) {
        throw new InvalidArgumentError(
          `Could not read “${bot.name}”: ${error instanceof InvalidArgumentError ? error.message : 'Check its SOUL.md file.'}`
        )
      }
    })
  )
  if (groups.get(groupId).revision !== group.revision) {
    throw new InvalidArgumentError('The Bot Group roster changed. Reopen the snapshot.')
  }
  const members = snapshots.map(({ member }) => member)
  const roleByBotId = new Map(group.members.map(({ botId }, index) => [botId, members[index].id]))
  const automations = snapshotTeamAutomations(
    runtime.requireStore().listAutomationsForScope?.({}).automations ?? [],
    roleByBotId
  )
  for (const [botId, roleId] of roleByBotId) {
    const drafts = sanitizeStoredTeamWebhookConditions(bots.get(botId)?.presetAutomationDrafts)
    for (const rule of drafts ?? []) {
      automations.push({ ...rule, id: randomUUID(), roleId })
    }
  }
  assertPortableTeamAutomations(members, automations)
  const choices = snapshots.flatMap(({ member, mcpChoices }) =>
    mcpChoices ? [[member.id, mcpChoices] as const] : []
  )
  return {
    config: BotTeamPresetConfigSchema.parse({
      name: group.name,
      members,
      ...(automations.length ? { automations } : {})
    }),
    revision: group.revision,
    ...(choices.length ? { mcpChoices: Object.fromEntries(choices) } : {})
  }
}

export async function snapshotBotGroup(
  runtime: OrcaRuntimeService,
  groupId: string
): Promise<BotTeamPresetConfig & Pick<BotTeamGroupSnapshot, 'mcpChoices'>> {
  const { config, mcpChoices } = await snapshotBotGroupWithSources(runtime, groupId)
  return mcpChoices ? { ...config, mcpChoices } : config
}
