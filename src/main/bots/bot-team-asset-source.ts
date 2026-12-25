import { readdir } from 'node:fs/promises'
import {
  BOT_TEAM_ASSET_DOCUMENT_MAX_BYTES,
  BOT_TEAM_STARTER_DIR,
  BotTeamAssetsSchema,
  type BotTeamAssetCapture,
  type BotTeamAssetDocument,
  type BotTeamAssetSource,
  type BotTeamAssetSourceCatalog,
  type BotTeamAssets
} from '../../shared/bots/bot-team-assets'
import { teamAssetTexts, teamMemberTexts } from '../../shared/bots/bot-team-texts'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { runtimeBotGroups } from './bot-group-runtime'
import { readBotOwnSkills } from './bot-own-skills'
import { buildTeamAssetFiles, isTeamAssetDocument } from './bot-team-assets'
import { assertPortableTeamTexts } from './bot-team-portable-text'
import { ownPath, validPartName, type Home } from './sharing/bot-share-own-path'
import { ownSkillFiles } from './sharing/bot-share-skills'
import { skillMdFor, withoutHiddenCharacters } from './sharing/bot-package-content'

import { BOT_AVATAR_FILE, parseBotAvatar } from '../../shared/bot-avatar'
import { packagedMascotLook } from '../../shared/bots/bot-package'
import {
  BOT_TEAM_PICTURE_MAX_BYTES,
  type BotTeamPresentation
} from '../../shared/bots/bot-team-presentation'
import { normalizeTeamPresentation, readTeamIntroduction } from './bot-team-presentation'
import { ownTeamBotHome, readOwnedTeamFile } from './bot-team-source-files'

function sourceBot(runtime: OrcaRuntimeService, source: BotTeamAssetSource) {
  const group = runtimeBotGroups(runtime).store.get(source.groupId)
  if (group.revision !== source.revision || group.remoteMembers?.length) {
    throw new InvalidArgumentError('The source Bot Group changed. Reopen the preset snapshot.')
  }
  const id = group.members[source.memberIndex]?.botId
  const bot = runtime.bots.list().find((entry) => entry.id === id)
  if (!bot || bot.hostId !== LOCAL_EXECUTION_HOST_ID) {
    throw new InvalidArgumentError('This source Bot is unavailable on this computer.')
  }
  return bot
}

function sourceHome(runtime: OrcaRuntimeService, source: BotTeamAssetSource): Promise<Home> {
  return ownTeamBotHome(sourceBot(runtime, source))
}

async function listStarter(home: Home): Promise<string[]> {
  const folder = await ownPath(home, BOT_TEAM_STARTER_DIR)
  const entries =
    folder && folder !== 'linked' ? await readdir(folder.own, { withFileTypes: true }) : []
  return entries
    .filter(
      (entry) =>
        entry.isFile() && isTeamAssetDocument(entry.name) && !/^skill\.md$/i.test(entry.name)
    )
    .map(({ name }) => name)
    .sort()
    .slice(0, 64)
}

async function readSourceText(
  home: Home,
  segments: string[],
  expectedHash?: string
): Promise<string> {
  const content = await readOwnedTeamFile(
    home,
    segments,
    BOT_TEAM_ASSET_DOCUMENT_MAX_BYTES,
    expectedHash
  )
  return new TextDecoder('utf-8', { fatal: true }).decode(content).replace(/\r\n?/g, '\n')
}

export async function captureTeamPresentation(
  runtime: OrcaRuntimeService,
  source: BotTeamAssetSource
): Promise<BotTeamPresentation> {
  const bot = sourceBot(runtime, source)
  const avatar = parseBotAvatar(bot.avatar)
  const intro = await readTeamIntroduction(bot).catch(() => {
    throw new InvalidArgumentError('The source introduction is linked, changed, or unreadable.')
  })
  const presentation: BotTeamPresentation = { intro }
  if (avatar?.kind === 'mascot') {
    presentation.picture = { kind: 'mascot', id: avatar.id, ...packagedMascotLook(bot) }
  }
  if (avatar?.kind === 'upload') {
    const home = await sourceHome(runtime, source)
    try {
      const bytes = await readOwnedTeamFile(home, [BOT_AVATAR_FILE], BOT_TEAM_PICTURE_MAX_BYTES)
      presentation.picture = { kind: 'image', png: bytes.toString('base64') }
    } catch {
      throw new InvalidArgumentError(
        'The source picture is missing, linked, changed, or too large.'
      )
    }
  }
  const current = sourceBot(runtime, source)
  if (
    current.avatar !== bot.avatar ||
    current.avatarColor !== bot.avatarColor ||
    current.avatarOutfit !== bot.avatarOutfit
  ) {
    throw new InvalidArgumentError('The source appearance changed. Choose it again.')
  }
  const clean = normalizeTeamPresentation(presentation)
  if (!clean) {
    throw new InvalidArgumentError('This Bot has no reusable picture or introduction.')
  }
  assertPortableTeamTexts(teamMemberTexts({ name: bot.name, presentation: clean }))
  return clean
}

export async function listBotTeamAssetSource(
  runtime: OrcaRuntimeService,
  source: BotTeamAssetSource
): Promise<BotTeamAssetSourceCatalog> {
  const home = await sourceHome(runtime, source)
  const [own, starter] = await Promise.all([readBotOwnSkills(home.real), listStarter(home)])
  sourceBot(runtime, source)
  return {
    skills: own.skills
      .filter(({ entry, name }) => name === entry && validPartName(name))
      .slice(0, 64)
      .map(({ name, description }) => ({ name, description })),
    starter
  }
}

export async function captureBotTeamAsset(
  runtime: OrcaRuntimeService,
  source: BotTeamAssetCapture
): Promise<BotTeamAssets> {
  const { name: botName } = sourceBot(runtime, source)
  const home = await sourceHome(runtime, source)
  let assets: BotTeamAssets
  try {
    if (source.kind === 'starter') {
      if (
        !isTeamAssetDocument(source.name) ||
        /^skill\.md$/i.test(source.name) ||
        source.name.includes('/')
      ) {
        throw new Error('team-source-file-not-supported')
      }
      const text = await readSourceText(home, [BOT_TEAM_STARTER_DIR, source.name])
      assets = { starter: [{ path: source.name, text: withoutHiddenCharacters(text) }] }
    } else {
      const own = await readBotOwnSkills(home.real)
      const skill = own.skills.find(({ entry, name }) => name === entry && name === source.name)
      if (!skill || !validPartName(skill.name)) {
        throw new Error('team-source-skill-not-owned')
      }
      const observed = await ownSkillFiles(skill.folder)
      const documents: BotTeamAssetDocument[] = []
      for (const file of observed) {
        if (file.classification !== 'text' || file.executable || !isTeamAssetDocument(file.path)) {
          continue
        }
        const segments = ['skills', skill.entry, ...file.path.split('/')]
        const raw = await readSourceText(home, segments, file.exactSha256)
        assertPortableTeamTexts(
          teamAssetTexts(botName, {
            skills: [
              { kind: 'bundled', name: skill.name, documents: [{ path: file.path, text: raw }] }
            ]
          })
        )
        const text = file.path === 'SKILL.md' ? skillMdFor(raw, skill.name)?.text : raw
        if (text !== undefined) {
          documents.push({ path: file.path, text: withoutHiddenCharacters(text) })
        }
      }
      assets = { skills: [{ kind: 'bundled', name: skill.name, documents }] }
    }
    assets = BotTeamAssetsSchema.parse(assets)
    buildTeamAssetFiles(assets)
    assertPortableTeamTexts(teamAssetTexts(botName, assets))
  } catch (error) {
    if (error instanceof InvalidArgumentError) {
      throw error
    }
    throw new InvalidArgumentError(
      'The selected reusable files are missing, linked, changed, or too large.'
    )
  }
  sourceBot(runtime, source)
  return assets
}
