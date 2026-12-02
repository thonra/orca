import { expect, it } from 'vitest'
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BotTeamAssets } from '../../shared/bots/bot-team-assets'
import { buildTeamAssetFiles } from './bot-team-assets'
import { linkedSkillRevision } from './bot-team-reviewed-skills'

it('limits reusable documents to content that cannot become provider settings or nested Skills', () => {
  const valid: BotTeamAssets = {
    skills: [
      {
        kind: 'bundled',
        name: 'team-checklist',
        documents: [
          { path: 'SKILL.md', text: '---\nname: team-checklist\ndescription: Checklist\n---\n' },
          { path: 'notes/review.md', text: 'Review notes.\n' }
        ]
      }
    ],
    starter: [{ path: 'welcome.md', text: 'Setup notes.\n' }]
  }
  expect(buildTeamAssetFiles(valid).map(({ path }) => path)).toEqual([
    'skills/team-checklist/SKILL.md',
    'skills/team-checklist/notes/review.md',
    'starter/welcome.md'
  ])
  for (const path of [
    '../README.md',
    'notes/AGENTS.md',
    'notes/SKILL.md',
    'MEMORY.md',
    'c:\\note.md'
  ]) {
    expect(() => buildTeamAssetFiles({ starter: [{ path, text: 'Fixture' }] })).toThrow(
      'Include only safe, unique text documents'
    )
  }
  expect(() =>
    buildTeamAssetFiles({
      skills: [
        {
          kind: 'bundled',
          name: 'team-checklist',
          documents: [
            {
              path: 'SKILL.md',
              text: '---\nname: team-checklist\ndescription: Checklist\nallowed-tools: Shell\n---\n'
            }
          ]
        }
      ]
    })
  ).toThrow('Include only safe, unique text documents')
})

it('binds the review to a specific linked directory and the files read from it', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-reviewed-skill-')))
  try {
    const chosen = join(root, 'chosen')
    const replacement = join(root, 'replacement')
    const text = '---\nname: checklist\ndescription: Fixture checklist.\n---\nReview.\n'
    for (const folder of [chosen, replacement]) {
      await mkdir(folder)
      await writeFile(join(folder, 'SKILL.md'), text)
      await writeFile(join(folder, 'references.md'), 'Original references.\n')
    }
    const file = join(chosen, 'SKILL.md')
    const reviewed = await linkedSkillRevision(file)
    await writeFile(file, text.replace('Review.', 'Revised.'))
    expect(await linkedSkillRevision(file)).not.toBe(reviewed)
    await writeFile(file, text)
    expect(await linkedSkillRevision(file)).toBe(reviewed)

    const document = join(chosen, 'references.md')
    await writeFile(document, 'Changed references.\n')
    expect(await linkedSkillRevision(file)).not.toBe(reviewed)
    await writeFile(document, 'Original references.\n')
    expect(await linkedSkillRevision(file)).toBe(reviewed)

    await rename(chosen, join(root, 'previous'))
    await rename(replacement, chosen)
    expect(await linkedSkillRevision(file)).not.toBe(reviewed)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
