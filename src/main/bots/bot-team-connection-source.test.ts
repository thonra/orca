import { expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { BotTeamConnectionRequirementsSchema } from '../../shared/bots/bot-team-connection-requirements'
import { newBotRecord } from './bot-new-record'
import { botToolsPath } from './bot-tools-path'
import { snapshotTeamConnections } from './bot-team-connection-source'

it('captures requirements without accounts, people, transport settings or credentials', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-team-connections-')))
  try {
    const bot = {
      ...newBotRecord({ name: 'Source Bot', agent: 'codex' }, 1, {}, []),
      folder: 'source',
      folderWorkspaceId: 'source-folder-id',
      hostMcpServers: true,
      slack: { appId: 'source-app', teamId: 'source-team', ownerUserId: 'source-owner' },
      slackMirror: true,
      members: [{ id: 'source-member', name: 'Fixture person', workspaceId: 'source-team' }]
    }
    const toolsFile = botToolsPath(join(root, bot.folder))
    const stored = JSON.stringify({
      servers: [
        {
          name: 'docs',
          url: 'https://example.invalid/source-endpoint',
          headers: { Authorization: 'source-header-sample' },
          credential: 'source-credential-tag'
        }
      ]
    })
    await mkdir(dirname(toolsFile), { recursive: true })
    await writeFile(toolsFile, stored)
    expect(await snapshotTeamConnections(bot, root)).toEqual({
      requirements: {
        connectors: ['slack'],
        tools: ['docs'],
        reviewHostTools: true,
        access: 'choose-people',
        slackReplies: 'mirror'
      }
    })
    expect(await readFile(toolsFile, 'utf8')).toBe(stored)
    expect(
      BotTeamConnectionRequirementsSchema.safeParse({
        connectors: ['slack'],
        accountId: 'source-team'
      }).success
    ).toBe(false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('retains the saved requirement intent and offers a choice when live names overflow', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-team-connection-choice-')))
  try {
    const bot = {
      ...newBotRecord(
        { name: 'Saved requirements', agent: 'codex' },
        1,
        {
          presetConnections: {
            connectors: ['slack'],
            tools: ['Retained'],
            access: 'choose-people',
            slackReplies: 'mirror'
          }
        },
        []
      ),
      folder: 'source',
      folderWorkspaceId: 'source-id'
    }
    const path = botToolsPath(join(root, bot.folder))
    await mkdir(dirname(path), { recursive: true })
    expect((await snapshotTeamConnections(bot, root)).requirements).toEqual(bot.presetConnections)
    const tool = (name: string) => ({ name, command: '/usr/bin/false', args: [] })
    const others = Array.from({ length: 32 }, (_, i) => `Tool-${i + 1}`)
    const stored = JSON.stringify({ servers: [tool('retained'), ...others.map(tool)] })
    await writeFile(path, stored)
    const result = await snapshotTeamConnections(bot, root)
    expect(result.requirements).toEqual(bot.presetConnections)
    expect(result.mcpChoices).toEqual(['Retained', ...others])
    expect(await readFile(path, 'utf8')).toBe(stored)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
