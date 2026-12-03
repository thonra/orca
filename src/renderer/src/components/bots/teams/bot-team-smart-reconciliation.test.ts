import { describe, expect, it } from 'vitest'
import {
  botSmartCurrentTeam,
  botSmartTeamReplySchema,
  matchesBotSmartTeamDraft
} from '../../../../../shared/bots/bot-smart-team-draft'
import { reconcileBotTeamSmartDraft } from './bot-team-smart-reconciliation'

describe('Team Smart draft contract', () => {
  it('preserves owner settings by role identity through a roster revision', () => {
    const { draft } = botSmartTeamReplySchema.parse({
      reply: 'Two roles cover the intake and dispatch work.',
      draft: {
        name: 'Dispatch desk',
        members: [
          { name: 'Intake', purpose: 'Triage reports.', soul: 'Record their source.' },
          { name: 'Dispatcher', purpose: 'Assign work.', soul: 'Check capacity.' }
        ]
      }
    })
    if (!draft) {
      throw new Error('Expected a roster')
    }
    expect(matchesBotSmartTeamDraft(draft)).toBe(true)
    const config = reconcileBotTeamSmartDraft(draft, undefined, [])
    const [intake, dispatcher] = config.members
    expect(intake.id).toMatch(/^[\da-f-]{36}$/)
    expect(dispatcher.id).not.toBe(intake.id)
    const edited = {
      ...config,
      members: [
        {
          ...intake,
          purpose: 'Check consent before triage.',
          agent: 'codex' as const,
          launch: { model: 'gpt-5.4' },
          connections: { tools: ['intake-index'], access: 'owner' as const },
          preferences: { home: 'choose' as const }
        },
        { ...dispatcher, permissionMode: 'ask' as const }
      ],
      automations: [
        {
          id: '8054950e-a1cc-467f-9d55-80945d59b714',
          roleId: intake.id,
          title: 'Daily intake',
          prompt: 'Review new submissions.',
          schedule: '0 9 * * *',
          runsIn: 'new' as const,
          results: 'chat' as const,
          wake: false
        }
      ]
    }
    const currentTeam = botSmartCurrentTeam(edited)
    expect(currentTeam.members[0]).toEqual({
      id: intake.id,
      name: 'Intake',
      purpose: 'Check consent before triage.',
      soul: 'Record their source.'
    })
    const revision = {
      members: [
        { id: dispatcher.id, purpose: 'Assign only approved work.' },
        { name: 'Liaison', purpose: 'Report status.', soul: 'Summarize changes.' },
        { id: intake.id }
      ]
    }
    expect(matchesBotSmartTeamDraft(revision, currentTeam)).toBe(true)
    const revised = reconcileBotTeamSmartDraft(revision, edited, [])
    expect(revised.members[0]).toEqual({
      ...edited.members[1],
      purpose: 'Assign only approved work.'
    })
    expect(revised.members[1].id).not.toBe(intake.id)
    expect(revised.members[1].id).not.toBe(dispatcher.id)
    expect(revised.members[2]).toEqual(edited.members[0])
    expect(revised.automations).toEqual(edited.automations)
    expect(matchesBotSmartTeamDraft({ members: [{ id: 'unissued-id' }] }, currentTeam)).toBe(false)
    expect(
      matchesBotSmartTeamDraft({ members: [{ id: intake.id }, { id: intake.id }] }, currentTeam)
    ).toBe(false)
  })

  it('binds preset recommendations to their catalog and refuses permissions in model output', () => {
    const members = [
      {
        id: 'investigator',
        name: 'Investigator',
        purpose: 'Collect evidence.',
        soul: 'Cite sources.'
      },
      {
        id: 'analyst',
        name: 'Analyst',
        purpose: 'Compare explanations.',
        soul: 'Use supplied evidence.'
      }
    ]
    const draft = { preset: 'investigation' as const, name: 'Incident team', members }
    expect(matchesBotSmartTeamDraft(draft)).toBe(true)
    const config = reconcileBotTeamSmartDraft(draft, undefined, [])
    expect(config.members[1]).toMatchObject({ id: 'analyst', agent: 'claude', tools: 'reply-only' })
    expect(
      matchesBotSmartTeamDraft(
        { members: [{ id: 'investigator' }] },
        botSmartCurrentTeam(config, 'investigation')
      )
    ).toBe(false)
    expect(
      botSmartTeamReplySchema.safeParse({
        reply: 'Changed the analyst.',
        draft: { members: [{ id: 'analyst', permissionMode: 'full-access' }] }
      }).success
    ).toBe(false)
  })
})
