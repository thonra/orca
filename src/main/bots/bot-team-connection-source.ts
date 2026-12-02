import { realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import {
  BotTeamConnectionRequirementsSchema,
  type BotTeamConnectionRequirements
} from '../../shared/bots/bot-team-connection-requirements'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { botToolsPath } from './bot-tools-path'
import { readBotToolConfiguration } from './bot-tools-snapshot'
import { ownPath, within } from './sharing/bot-share-own-path'
import { deriveConnectors } from './sharing/bot-share-sources'

const toolsSegments = relative('home', botToolsPath('home')).split(sep)

export async function snapshotTeamConnections(
  bot: Bot,
  root: string
): Promise<BotTeamConnectionRequirements | undefined> {
  const path = join(root, bot.folder)
  try {
    const real = await realpath(path)
    if (real !== join(root, bot.folder) || !within(root, real)) {
      throw new Error('bot-home-not-owned')
    }
    const file = await ownPath({ path, real }, ...toolsSegments)
    if (file === 'linked') {
      throw new Error('bot-tools-not-owned')
    }
    const tools = file ? (await readBotToolConfiguration(real)).servers.map(({ name }) => name) : []
    const connectors = deriveConnectors(bot, { schedules: [], eventSuggestions: [] })
    if (!connectors.length && !tools.length && !bot.hostMcpServers && bot.members.length === 0) {
      return undefined
    }
    return BotTeamConnectionRequirementsSchema.parse({
      ...(connectors.length ? { connectors } : {}),
      ...(tools.length ? { tools } : {}),
      ...(bot.hostMcpServers ? { reviewHostTools: true } : {}),
      access: bot.members.length ? 'choose-people' : 'owner',
      ...(connectors.includes('slack') && bot.slackMirror !== undefined
        ? { slackReplies: bot.slackMirror ? 'mirror' : 'orca' }
        : {})
    })
  } catch {
    throw new InvalidArgumentError(`Connections and tools for “${bot.name}” could not be read.`)
  }
}
