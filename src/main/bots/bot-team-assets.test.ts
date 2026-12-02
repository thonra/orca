import { expect, it } from 'vitest'
import type { BotTeamAssets } from '../../shared/bots/bot-team-assets'
import { buildTeamAssetFiles } from './bot-team-assets'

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
