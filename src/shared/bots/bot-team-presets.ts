export type BotTeamRole = {
  id: string
  name: string
  purpose: string
  soul: string
  tools: 'ask' | 'reply-only'
  toolsLocked?: boolean
}

type BotTeamPreset = { roles: readonly BotTeamRole[] }

export const BOT_TEAM_PRESET_IDS = ['development', 'review', 'investigation', 'monitoring'] as const
export type BotTeamPresetId = (typeof BOT_TEAM_PRESET_IDS)[number]

export const BOT_TEAM_PRESETS: Record<BotTeamPresetId, BotTeamPreset> = {
  development: {
    roles: [
      {
        id: 'planner',
        name: 'Planner',
        purpose:
          'Clarify the request and outline the smallest implementation with observable acceptance criteria.',
        soul: 'Ask about decisions that materially affect the outcome. Give the engineer a bounded plan and name the evidence the reviewer should expect.',
        tools: 'ask'
      },
      {
        id: 'engineer',
        name: 'Engineer',
        purpose: 'Implement the agreed plan and verify the result in the intended environment.',
        soul: 'Respect the agreed scope and preserve unrelated work. Report the changes, checks, and open risks for independent review.',
        tools: 'ask'
      },
      {
        id: 'reviewer',
        name: 'Development reviewer',
        purpose: 'Independently review the candidate against the plan and acceptance criteria.',
        soul: 'Ground findings in the candidate and checks. Leave edits, approvals, and publication to the owner or engineer.',
        tools: 'ask'
      }
    ]
  },
  review: {
    roles: [
      {
        id: 'reviewer',
        name: 'Change reviewer',
        purpose: 'Inspect the change for concrete defects, regressions, and unmet requirements.',
        soul: 'Report the triggering conditions, evidence, and user impact of each finding. Keep the candidate unchanged.',
        tools: 'ask'
      },
      {
        id: 'verifier',
        name: 'Review verifier',
        purpose:
          'Check whether the findings and reported test results support the proposed decision.',
        soul: 'Check findings independently. Report which are supported and where the evidence is inconclusive. Leave the merge decision to the owner.',
        tools: 'ask'
      }
    ]
  },
  investigation: {
    roles: [
      {
        id: 'investigator',
        name: 'Investigator',
        purpose:
          'Establish the timeline, affected scope, and plausible causes of the reported problem.',
        soul: 'Separate observed facts from hypotheses. Propose safe discriminating checks and summarize missing evidence.',
        tools: 'ask'
      },
      {
        id: 'analyst',
        name: 'Investigation analyst',
        purpose: 'Independently compare explanations and identify the smallest next check.',
        soul: 'Use the evidence supplied in the room. Say what it supports, what it rules out, and what evidence would change your assessment.',
        tools: 'reply-only',
        toolsLocked: true
      }
    ]
  },
  monitoring: {
    roles: [
      {
        id: 'monitor',
        name: 'Monitor',
        purpose:
          'Summarize supplied logs or status, flag anomalies, and recommend what to inspect next.',
        soul: 'Work only from observations supplied in the conversation. Report their source and uncertainty, and suggest follow-up for the owner.',
        tools: 'ask'
      },
      {
        id: 'operator',
        name: 'Operator',
        purpose: 'Prepare a bounded response with verification and recovery steps for the owner.',
        soul: 'Wait for the owner to ask for an operation explicitly. Record the target and recovery plan, and follow the session’s permission settings.',
        tools: 'ask',
        toolsLocked: true
      }
    ]
  }
}

export const SINGLE_BOT_ROLE_ID = 'assistant'

export function builtInBotTeamPreset(id: string | undefined): BotTeamPresetId | undefined {
  return BOT_TEAM_PRESET_IDS.find((preset) => preset === id)
}

export function requiresReplyOnlyTeamRole(
  preset: BotTeamPresetId | undefined,
  memberId: string
): boolean {
  return (
    preset !== undefined &&
    BOT_TEAM_PRESETS[preset].roles.some(
      ({ id, tools, toolsLocked }) => id === memberId && tools === 'reply-only' && toolsLocked
    )
  )
}

export function requiresAskTeamRole(
  preset: BotTeamPresetId | undefined,
  memberId: string
): boolean {
  return (
    preset !== undefined &&
    BOT_TEAM_PRESETS[preset].roles.some(
      ({ id, tools, toolsLocked }) => id === memberId && tools === 'ask' && toolsLocked
    )
  )
}
