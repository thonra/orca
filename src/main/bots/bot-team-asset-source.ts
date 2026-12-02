import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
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
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { runtimeBotGroups } from './bot-group-runtime'
import { botHomeFolder, botsRootFolder } from './bot-home'
import { readBotOwnSkills } from './bot-own-skills'
import { isTeamAssetDocument, teamAssetText } from './bot-team-assets'
import { assertPortableTeamText } from './bot-team-portable-text'
import { ownPath, validPartName, within, type Home } from './sharing/bot-share-own-path'
import { ownSkillFiles } from './sharing/bot-share-skills'
import { skillMdFor, withoutHiddenCharacters } from './sharing/bot-package-content'

import { BOT_AVATAR_FILE, parseBotAvatar } from '../../shared/bot-avatar'
import { packagedMascotLook } from '../../shared/bots/bot-package'
import {
  BOT_TEAM_PICTURE_MAX_BYTES,
  type BotTeamPresentation
} from '../../shared/bots/bot-team-presentation'
import { normalizeTeamPresentation } from './bot-team-presentation'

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

async function sourceHome(runtime: OrcaRuntimeService, source: BotTeamAssetSource) {
  const bot = sourceBot(runtime, source)
  const path = botHomeFolder(bot)
  const [root, real] = await Promise.all([realpath(botsRootFolder()), realpath(path)])
  if (real !== join(root, bot.folder) || !within(root, real)) {
    throw new InvalidArgumentError('Reusable files must be owned by the source Bot.')
  }
  return { path, real }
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

async function readSourceBytes(
  home: Home,
  segments: string[],
  maxBytes: number,
  expectedHash?: string
): Promise<Buffer> {
  const entry = await ownPath(home, ...segments)
  if (!entry || entry === 'linked') {
    throw new Error('team-source-file-not-owned')
  }
  const file = await open(
    entry.own,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const before = await file.stat()
    if (!before.isFile() || before.size > maxBytes) {
      throw new Error('team-source-file-size')
    }
    const buffer = Buffer.alloc(before.size + 1)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    const after = await file.stat()
    const stillOwned = await ownPath(home, ...segments)
    const content = buffer.subarray(0, bytesRead)
    if (
      bytesRead !== before.size ||
      before.mtimeMs !== after.mtimeMs ||
      !stillOwned ||
      stillOwned === 'linked' ||
      stillOwned.own !== entry.own ||
      (expectedHash && createHash('sha256').update(content).digest('hex') !== expectedHash)
    ) {
      throw new Error('team-source-file-changed')
    }
    return content
  } finally {
    await file.close()
  }
}

async function readSourceText(
  home: Home,
  segments: string[],
  expectedHash?: string
): Promise<string> {
  const content = await readSourceBytes(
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
  const presentation: BotTeamPresentation = { intro: bot.presetIntro }
  if (avatar?.kind === 'mascot') {
    presentation.picture = { kind: 'mascot', id: avatar.id, ...packagedMascotLook(bot) }
  }
  if (avatar?.kind === 'upload') {
    const home = await sourceHome(runtime, source)
    try {
      const bytes = await readSourceBytes(home, [BOT_AVATAR_FILE], BOT_TEAM_PICTURE_MAX_BYTES)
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
    current.presetIntro !== bot.presetIntro ||
    current.avatarColor !== bot.avatarColor ||
    current.avatarOutfit !== bot.avatarOutfit
  ) {
    throw new InvalidArgumentError('The source appearance changed. Choose it again.')
  }
  const clean = normalizeTeamPresentation(presentation)
  if (!clean) {
    throw new InvalidArgumentError('This Bot has no reusable picture or introduction.')
  }
  assertPortableTeamText(clean.intro ?? '')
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
        assertPortableTeamText(raw)
        const text = file.path === 'SKILL.md' ? skillMdFor(raw, skill.name)?.text : raw
        if (text !== undefined) {
          documents.push({ path: file.path, text: withoutHiddenCharacters(text) })
        }
      }
      assets = { skills: [{ kind: 'bundled', name: skill.name, documents }] }
    }
    assets = BotTeamAssetsSchema.parse(assets)
    assertPortableTeamText(...teamAssetText(assets))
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
