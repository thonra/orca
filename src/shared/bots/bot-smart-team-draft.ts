import * as z from 'zod'
import { BotNameSchema, BOT_NAME_MAX_LENGTH } from '../bot-types'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_GROUP_MAX_MEMBERS } from './bot-group-record-schema'
import { BOT_PURPOSE_MAX_LENGTH } from './bot-proposal'
import { BOT_TEAM_SOUL_LIMIT, type BotTeamPresetConfig } from './bot-team-library'
import { BOT_TEAM_PRESET_IDS, BOT_TEAM_PRESETS, type BotTeamPresetId } from './bot-team-presets'

const roleId = () => z.string().regex(/^[a-z0-9-]{1,64}$/)

export const botSmartCurrentTeamSchema = lazyZodSchema(() =>
  z.strictObject({
    preset: z.enum(BOT_TEAM_PRESET_IDS).optional(),
    name: z.string().max(BOT_NAME_MAX_LENGTH),
    members: z
      .array(
        z.strictObject({
          id: roleId(),
          name: z.string().max(BOT_NAME_MAX_LENGTH),
          purpose: z.string().max(BOT_PURPOSE_MAX_LENGTH),
          soul: z.string().max(BOT_TEAM_SOUL_LIMIT)
        })
      )
      .max(BOT_GROUP_MAX_MEMBERS)
  })
)

const botSmartTeamRoleSchema = lazyZodSchema(() =>
  z.strictObject({
    id: roleId().optional(),
    name: BotNameSchema.optional(),
    purpose: z.string().trim().min(1).max(BOT_PURPOSE_MAX_LENGTH).optional(),
    soul: z.string().trim().min(1).max(BOT_TEAM_SOUL_LIMIT).optional()
  })
)

const botSmartTeamDraftSchema = lazyZodSchema(() =>
  z.strictObject({
    preset: z.enum(BOT_TEAM_PRESET_IDS).optional(),
    name: BotNameSchema.optional(),
    members: z.array(botSmartTeamRoleSchema).min(1).max(BOT_GROUP_MAX_MEMBERS)
  })
)

export const botSmartTeamReplySchema = lazyZodSchema(() =>
  z.strictObject({
    reply: z.string().trim().min(1).max(1000),
    draft: botSmartTeamDraftSchema.nullable()
  })
)

export type BotSmartTeamDraft = z.infer<typeof botSmartTeamDraftSchema>
export type BotSmartCurrentTeam = z.infer<typeof botSmartCurrentTeamSchema>

export function botSmartCurrentTeam(
  config: BotTeamPresetConfig,
  preset?: BotTeamPresetId
): BotSmartCurrentTeam {
  return {
    preset,
    name: config.name,
    members: config.members.map(({ id, name, purpose, soul }) => ({ id, name, purpose, soul }))
  }
}

export function matchesBotSmartTeamDraft(
  draft: BotSmartTeamDraft,
  current?: BotSmartCurrentTeam
): boolean {
  if ((current && draft.preset) || (!current && !draft.name)) {
    return false
  }
  const expected = draft.preset
    ? BOT_TEAM_PRESETS[draft.preset].roles
    : current?.preset
      ? current.members
      : undefined
  if (
    expected &&
    (expected.length !== draft.members.length ||
      expected.some(({ id }, index) => draft.members[index].id !== id))
  ) {
    return false
  }

  const existing = new Map(current?.members.map((member) => [member.id, member]))
  const seen = new Set<string>()
  const names = new Set<string>()
  return draft.members.every(({ id, name, purpose, soul }) => {
    const prior = id ? existing.get(id) : undefined
    if (
      (id && (seen.has(id) || (!draft.preset && !prior))) ||
      (!prior && !(name && purpose && soul))
    ) {
      return false
    }
    if (id) {
      seen.add(id)
    }
    const label = (name ?? prior?.name ?? '').trim().toLowerCase()
    if (label && names.has(label)) {
      return false
    }
    names.add(label)
    return true
  })
}
