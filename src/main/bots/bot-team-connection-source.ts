import { realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import {
  BOT_TEAM_MCP_REQUIREMENT_LIMIT,
  BotTeamConnectionRequirementsSchema,
  type BotTeamConnectionRequirements
} from '../../shared/bots/bot-team-connection-requirements'
import { redactBotText, scanBotText } from '../../shared/bots/bot-text-scan'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { botToolsPath } from './bot-tools-path'
import { readBotToolConfiguration } from './bot-tools-snapshot'
import { ownPath, within } from './sharing/bot-share-own-path'
import { deriveConnectors } from './sharing/bot-share-sources'

const toolsSegments = relative('home', botToolsPath('home')).split(sep)

export type BotTeamConnectionSnapshot = {
  requirements?: BotTeamConnectionRequirements
  mcpChoices?: string[]
}

function portableToolName(name: string): boolean {
  return !redactBotText(name).leftOut && !scanBotText(name).some(({ kind }) => kind === 'secret')
}

export async function snapshotTeamConnections(
  bot: Bot,
  root: string
): Promise<BotTeamConnectionSnapshot> {
  const path = join(root, bot.folder)
  try {
    const real = await realpath(path)
    if (real !== path || !within(root, real)) {
      throw new Error('bot-home-not-owned')
    }
    const file = await ownPath({ path, real }, ...toolsSegments)
    if (file === 'linked') {
      throw new Error('bot-tools-not-owned')
    }
    const saved = bot.presetConnections
    const activeTools = file
      ? (await readBotToolConfiguration(real)).servers
          .map(({ name }) => name)
          .filter(portableToolName)
      : []
    const savedTools = (saved?.tools ?? []).filter(portableToolName)
    const byName = new Map(savedTools.map((name) => [name.toLowerCase(), name]))
    for (const name of activeTools) {
      const key = name.toLowerCase()
      if (!byName.has(key)) {
        byName.set(key, name)
      }
    }
    const tools = [...byName.values()]
    const activeConnectors = deriveConnectors(bot, { schedules: [], eventSuggestions: [] })
    const connectors = [...new Set([...(saved?.connectors ?? []), ...activeConnectors])]
    const reviewHostTools = Boolean(saved?.reviewHostTools || bot.hostMcpServers)
    const configured = Boolean(activeConnectors.length || activeTools.length || bot.hostMcpServers)
    const access = bot.members.length
      ? 'choose-people'
      : (saved?.access ?? (configured ? 'owner' : undefined))
    if (!connectors.length && !tools.length && !reviewHostTools && !access) {
      return {}
    }
    const slackReplies =
      activeConnectors.includes('slack') && bot.slackMirror !== undefined
        ? bot.slackMirror
          ? 'mirror'
          : 'orca'
        : saved?.slackReplies
    const mcpChoices = tools.length > BOT_TEAM_MCP_REQUIREMENT_LIMIT ? tools : undefined
    const selected = mcpChoices ? savedTools : tools
    return {
      requirements: BotTeamConnectionRequirementsSchema.parse({
        connectors: connectors.length ? connectors : undefined,
        tools: selected.length ? selected : undefined,
        reviewHostTools: reviewHostTools ? true : undefined,
        access,
        slackReplies
      }),
      mcpChoices
    }
  } catch {
    throw new InvalidArgumentError(`Connections and tools for “${bot.name}” could not be read.`)
  }
}
