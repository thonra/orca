// Every text a team preset or deployment carries, with where it is, so the host's credential check and
// the dialog's reminder read the same fields.
import type { BotLaunch } from './bot-launch'
import type { BotTeamAssets } from './bot-team-assets'
import type { BotTeamAutomationRule } from './bot-team-automation-rules'
import { teamCredentialLevel, type TeamCredentialPlace } from './bot-team-credentials'
import type { BotTeamPresetConfig, BotTeamPresetMember } from './bot-team-library'

export type TeamText = readonly [place: TeamCredentialPlace, text: string]

type TeamMember = Pick<BotTeamPresetMember, 'name'> &
  Partial<
    Pick<
      BotTeamPresetMember,
      'purpose' | 'soul' | 'preferences' | 'presentation' | 'connections' | 'launch' | 'assets'
    >
  >

/** The name, unless it holds a credential itself. */
const sayable = (name: string | undefined): string | undefined =>
  name && teamCredentialLevel(name) !== 'secret' ? name : undefined

function launchTexts(launch: BotLaunch | undefined): string[] {
  return launch ? [launch.model ?? '', ...Object.entries(launch.options ?? {}).flat()] : []
}

export function teamAssetTexts(botName: string, assets: BotTeamAssets | undefined): TeamText[] {
  const bot = sayable(botName)
  const file = (path: string, ...texts: string[]): TeamText[] =>
    [path, ...texts].map((text) => [{ field: 'file', bot, item: sayable(path) }, text])
  return [
    ...(assets?.starter ?? []).flatMap(({ path, text }) => file(path, text)),
    ...(assets?.skills ?? []).flatMap((skill) =>
      skill.kind === 'catalog'
        ? file(skill.name, skill.source, skill.ref.sourceId)
        : [
            ...file(skill.name),
            ...skill.documents.flatMap(({ path, text }) => file(`${skill.name}/${path}`, text))
          ]
    )
  ]
}

export function teamMemberTexts(member: TeamMember): TeamText[] {
  const bot = sayable(member.name)
  const own: [TeamCredentialPlace['field'], (string | undefined)[]][] = [
    ['name', [member.name]],
    ['purpose', [member.purpose]],
    ['soul', [member.soul]],
    ['focus', [member.preferences?.lookAround?.focus]],
    ['intro', [member.presentation?.intro]],
    ['connections', member.connections?.tools ?? []],
    ['launch', launchTexts(member.launch)]
  ]
  return [
    ...own.flatMap(([field, texts]) => texts.map((text): TeamText => [{ field, bot }, text ?? ''])),
    ...teamAssetTexts(member.name, member.assets)
  ]
}

export function teamAutomationTexts(
  members: readonly Pick<BotTeamPresetMember, 'id' | 'name'>[],
  rules: readonly BotTeamAutomationRule[] | undefined
): TeamText[] {
  return (rules ?? []).flatMap((rule) => {
    const bot = sayable(members.find(({ id }) => id === rule.roleId)?.name)
    const item = sayable(rule.title)
    const own: [TeamCredentialPlace['field'], (string | undefined)[]][] = [
      ['automation-title', [rule.title]],
      ['automation-prompt', [rule.prompt]],
      ['automation-filter', (rule.events ?? []).map(({ textContains }) => textContains)],
      [
        'automation-webhook',
        (rule.events ?? []).flatMap(({ where, subject }) => [
          ...(where ?? []).flatMap(({ values }) => values ?? []),
          subject
        ])
      ],
      ['automation-launch', launchTexts(rule.agentSetup?.launch)]
    ]
    return own.flatMap(([field, texts]) =>
      texts.map((text): TeamText => [{ field, bot, item }, text ?? ''])
    )
  })
}

/** The places whose text only names a credential, each once: worth a look, not refused. */
export function teamCredentialMentions(team: BotTeamPresetConfig): TeamCredentialPlace[] {
  const texts: TeamText[] = [
    [{ field: 'team-name' }, team.name],
    ...team.members.flatMap(teamMemberTexts),
    ...teamAutomationTexts(team.members, team.automations)
  ]
  const places = new Map<string, TeamCredentialPlace>()
  for (const [place, text] of texts) {
    if (teamCredentialLevel(text) === 'mention') {
      places.set(JSON.stringify(place), place)
    }
  }
  return [...places.values()]
}
