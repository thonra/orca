import { dirname, join } from 'node:path'
import type { BotTeamMemberDraft } from '../../shared/bots/bot-team-deployment'
import {
  BOT_TEAM_ASSET_DOCUMENT_MAX_BYTES,
  BOT_TEAM_MEMBER_ASSET_MAX_BYTES,
  BOT_TEAM_STARTER_DIR,
  type BotTeamAssetDocument,
  type BotTeamAssets
} from '../../shared/bots/bot-team-assets'
import { BOT_OWN_SKILLS_FOLDER } from '../../shared/bots/bot-package'
import {
  validateSkillPackageName,
  validateSkillPackagePath
} from '../../shared/skills/packages/skill-package-manifest'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import type { BotHomeFilesystem } from './bot-home'
import { resolveSmartBotSkills } from './bot-smart-skill-catalog'
import {
  linkedSkillReview,
  linkedSkillRevision,
  type ReviewedSkillLink
} from './bot-team-reviewed-skills'
import { isSkillDocument, skillMdFor, withoutHiddenCharacters } from './sharing/bot-package-content'

export function isTeamAssetDocument(path: string): boolean {
  try {
    validateSkillPackagePath(path)
    return (
      isSkillDocument(path) &&
      !path.split('/').some((part) => /^(?:memory|memory\.md)$/i.test(part)) &&
      (path === 'SKILL.md' || !path.toLowerCase().endsWith('/skill.md'))
    )
  } catch {
    return false
  }
}

export function buildTeamAssetFiles(assets: BotTeamAssets): BotTeamAssetDocument[] {
  const files: BotTeamAssetDocument[] = []
  const paths = new Set<string>()
  const names = new Set<string>()
  let bytes = 0
  const add = (path: string, text: string): void => {
    const key = path.toLowerCase()
    const count = Buffer.byteLength(text, 'utf8')
    bytes += count
    if (
      count > BOT_TEAM_ASSET_DOCUMENT_MAX_BYTES ||
      bytes > BOT_TEAM_MEMBER_ASSET_MAX_BYTES ||
      [...paths].some(
        (saved) => saved === key || saved.startsWith(`${key}/`) || key.startsWith(`${saved}/`)
      ) ||
      text.includes('\0')
    ) {
      throw new Error('team-asset-document-invalid')
    }
    paths.add(key)
    files.push({ path, text: withoutHiddenCharacters(text.replace(/\r\n?/g, '\n')) })
  }
  try {
    for (const skill of assets.skills ?? []) {
      const key = skill.name.toLowerCase()
      if (names.has(key)) {
        throw new Error('team-skill-name-repeated')
      }
      names.add(key)
      if (skill.kind !== 'bundled') {
        continue
      }
      validateSkillPackageName(skill.name)
      let validSkill = false
      for (const { path, text } of skill.documents) {
        if (!isTeamAssetDocument(path)) {
          throw new Error('team-skill-document-invalid')
        }
        let content = text
        if (path === 'SKILL.md') {
          const sanitized = skillMdFor(text.replace(/\r\n?/g, '\n'), skill.name)
          if (!sanitized || sanitized.dropped.length > 0) {
            throw new Error('team-skill-metadata-invalid')
          }
          validSkill = true
          content = sanitized.text
        }
        add(`${BOT_OWN_SKILLS_FOLDER}/${skill.name}/${path}`, content)
      }
      if (!validSkill) {
        throw new Error('team-skill-description-missing')
      }
    }
    for (const { path, text } of assets.starter ?? []) {
      if (/^skill\.md$/i.test(path) || !isTeamAssetDocument(path)) {
        throw new Error('team-starter-document-invalid')
      }
      add(`${BOT_TEAM_STARTER_DIR}/${path}`, text)
    }
  } catch {
    throw new InvalidArgumentError(
      'Review the reusable team documents. Include only safe, unique text documents and valid Skills.'
    )
  }
  return files
}

export function teamAssetText(assets: BotTeamAssets): string[] {
  buildTeamAssetFiles(assets)
  return [
    ...(assets.starter ?? []).flatMap(({ path, text }) => [path, text]),
    ...(assets.skills ?? []).flatMap((skill) =>
      skill.kind === 'catalog'
        ? [skill.name, skill.source, skill.ref.sourceId]
        : [skill.name, ...skill.documents.flatMap(({ path, text }) => [path, text])]
    )
  ]
}

export async function resolveTeamAssetSkills(
  runtime: OrcaRuntimeService,
  { id, name: botName, agent, assets, homeTarget }: BotTeamMemberDraft,
  teamTarget: { id: string; name: string }
): Promise<ReviewedSkillLink[]> {
  const selected = assets?.skills ?? []
  if (selected.length > 0 && agent !== 'codex' && agent !== 'claude') {
    throw new InvalidArgumentError(
      `Choose a supported agent or remove the Skills for “${botName}”.`
    )
  }
  const catalog = selected.filter((skill) => skill.kind === 'catalog')
  const { resolved, rejected, sourceProjects } = await resolveSmartBotSkills(
    runtime,
    catalog.map(({ ref }) => ref),
    agent
  )
  if (rejected.length > 0 || resolved.some((skill, index) => skill.name !== catalog[index].name)) {
    throw new InvalidArgumentError(
      `One or more Skills for “${botName}” are unavailable on this computer. Replace or skip them and review again.`
    )
  }
  try {
    return await Promise.all(
      resolved.map(async (skill) => ({
        skill,
        revision: await linkedSkillRevision(skill.skillFile),
        review: linkedSkillReview(id, skill, sourceProjects, homeTarget ?? teamTarget)
      }))
    )
  } catch {
    throw new InvalidArgumentError(
      `The linked Skills for “${botName}” could not be reviewed. Replace or skip them.`
    )
  }
}

export async function writeTeamAssetFiles(
  fs: BotHomeFilesystem,
  home: string,
  files: readonly BotTeamAssetDocument[]
): Promise<void> {
  for (const { path, text } of files) {
    const dest = join(home, ...path.split('/'))
    await fs.makeDirectory(dirname(dest))
    if (!(await fs.writeText(dest, text, { exclusive: true }))) {
      throw new Error('A reusable team document already exists in the new Bot home.')
    }
  }
}
