import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { smartSkillKey, type PersistedSmartBotSkill } from '../../shared/bots/bot-smart-skills'
import type { BotTeamSkillLinkReview } from '../../shared/bots/bot-team-assets'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { ownSkillFiles } from './sharing/bot-share-skills'

export type ReviewedSkillLink = {
  skill: PersistedSmartBotSkill
  revision: string
  review: BotTeamSkillLinkReview
}

export type ReviewedTeamSkills = ReadonlyMap<string, readonly ReviewedSkillLink[]>
export type TeamSkillRevisions = Record<string, string[]>

export async function linkedSkillRevision(skillFile: string): Promise<string> {
  const directory = dirname(skillFile)
  const before = await lstat(directory, { bigint: true })
  const files = await ownSkillFiles(directory)
  const after = await lstat(directory, { bigint: true })
  if (
    !before.isDirectory() ||
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.ctimeNs !== after.ctimeNs ||
    !files.some(({ path }) => path === 'SKILL.md')
  ) {
    throw new Error('team-skill-source-changed')
  }
  return createHash('sha256')
    .update([before.dev, before.ino, before.birthtimeNs].join(':'))
    .update(
      JSON.stringify(
        files.map(({ path, exactSha256, executable }) => [path, exactSha256, executable])
      )
    )
    .digest('hex')
}

function skillApprovalRevision(link: ReviewedSkillLink): string {
  return createHash('sha256')
    .update(JSON.stringify([link.revision, link.review]))
    .digest('hex')
}

function approvalRevisions(links: readonly ReviewedSkillLink[]): string[] {
  return links.map(skillApprovalRevision)
}

export function teamSkillRevisions(skills: ReviewedTeamSkills): TeamSkillRevisions | undefined {
  const entries = [...skills].flatMap(([roleId, links]) =>
    links.length ? [[roleId, approvalRevisions(links)] as const] : []
  )
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function assertReviewedSkillLinks(
  skills: ReviewedTeamSkills,
  revisions?: TeamSkillRevisions
): void {
  for (const [roleId, links] of skills) {
    if (
      links.length > 0 &&
      JSON.stringify(revisions?.[roleId]) !== JSON.stringify(approvalRevisions(links))
    ) {
      throw new InvalidArgumentError('A linked Skill changed. Replace or skip it and review again.')
    }
  }
}

export function reviewedSkillSources(skills: ReviewedTeamSkills): BotTeamSkillLinkReview[] {
  return [...skills.values()].flatMap((links) => links.map(({ review }) => review))
}

export function assertApprovedOutsideSkillSources(
  skills: ReviewedTeamSkills,
  approved: readonly string[] = []
): void {
  const required = reviewedSkillSources(skills).filter(({ outside }) => outside)
  if (required.length !== approved.length || required.some(({ id }) => !approved.includes(id))) {
    throw new InvalidArgumentError('Confirm the linked Skills from outside the target project.')
  }
}

export async function confirmLinkedSkillFiles(links: readonly ReviewedSkillLink[]): Promise<void> {
  try {
    for (const { skill, revision } of links) {
      if ((await linkedSkillRevision(skill.skillFile)) !== revision) {
        throw new Error('team-skill-source-changed')
      }
    }
  } catch {
    throw new InvalidArgumentError('A linked Skill changed. Replace or skip it and review again.')
  }
}

export function linkedSkillReview(
  roleId: string,
  skill: PersistedSmartBotSkill,
  sourceProjects: ReadonlyMap<string, readonly string[]>,
  target: { id: string; name: string }
): BotTeamSkillLinkReview {
  const ref = smartSkillKey(skill.ref)
  const groups = sourceProjects.get(ref)
  return {
    id: JSON.stringify([roleId, ref]),
    roleId,
    name: skill.name,
    source: skill.sourceLabel,
    outside: groups && !groups.includes(target.id) ? target.name : undefined
  }
}
