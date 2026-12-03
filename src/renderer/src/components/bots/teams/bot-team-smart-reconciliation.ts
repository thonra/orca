import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  botTeamBuiltInPermissions,
  type BotTeamPresetConfig
} from '../../../../../shared/bots/bot-team-library'
import { BOT_TEAM_PRESETS } from '../../../../../shared/bots/bot-team-presets'
import type { BotSmartTeamDraft } from '../../../../../shared/bots/bot-smart-team-draft'
import { freeBotName } from '../sharing/new-bot-from-share'

export function reconcileBotTeamSmartDraft(
  draft: BotSmartTeamDraft,
  current: BotTeamPresetConfig | undefined,
  existingBots: readonly { name: string }[]
): BotTeamPresetConfig {
  const existing = new Map(current?.members.map((member) => [member.id, member]))
  const names = [
    ...existingBots,
    ...draft.members.flatMap(({ id, name }) => {
      const member = id && existing.get(id)
      return member ? [{ name: name ?? member.name }] : []
    })
  ]
  const members = draft.members.map(({ id, name, purpose, soul }) => {
    const member = id && existing.get(id)
    if (member) {
      return {
        ...member,
        name: name ?? member.name,
        purpose: purpose ?? member.purpose,
        soul: soul ?? member.soul
      }
    }
    const nextName = freeBotName(name ?? '', names)
    names.push({ name: nextName })
    const presetRole =
      draft.preset && BOT_TEAM_PRESETS[draft.preset].roles.find((role) => role.id === id)
    return {
      id: presetRole ? presetRole.id : createNonSecureContextUuid(),
      name: nextName,
      purpose: purpose ?? '',
      soul: soul ?? '',
      ...(presetRole
        ? botTeamBuiltInPermissions(presetRole.tools, presetRole.toolsLocked)
        : { permissionMode: 'ask' as const }),
      ...(!draft.preset && draft.members.length === 1
        ? { preferences: { home: 'target' as const, sidebar: 'target' as const } }
        : {})
    }
  })
  return {
    ...current,
    name: draft.name ?? current?.name ?? '',
    members
  }
}
