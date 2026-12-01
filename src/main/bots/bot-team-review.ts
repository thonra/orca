import { canUseTeamPermission, type BotTeamDraft } from '../../shared/bots/bot-team-deployment'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError } from '../runtime/rpc/core'
import { BOT_TEAM_PRESETS, SINGLE_BOT_ROLE_ID } from '../../shared/bots/bot-team-presets'
import { botLaunchSeedOptions } from '../../shared/bots/bot-launch'
import { supportedStructuredSeedOptions } from '../runtime/agent-session/installation/structured-agent-runtime-metadata'
import { hostBotAgentChoices } from '../runtime/rpc/methods/bots-agent-choices'

export async function validateBotTeamDraft(
  runtime: OrcaRuntimeService,
  draft: BotTeamDraft
): Promise<void> {
  const expected =
    draft.preset === 'single'
      ? [{ id: SINGLE_BOT_ROLE_ID, tools: 'ask' }]
      : BOT_TEAM_PRESETS[draft.preset].roles
  if (
    expected.length !== draft.members.length ||
    expected.some(
      (role, index) =>
        role.id !== draft.members[index].id ||
        (role.tools === 'reply-only' && draft.members[index].tools !== 'reply-only')
    ) ||
    (draft.preset === 'monitoring' && draft.members[1].tools !== 'ask')
  ) {
    throw new InvalidArgumentError('The selected preset’s roles or tool restrictions changed.')
  }
  const { agents, unavailable } = await hostBotAgentChoices(runtime)
  const names = new Set<string>()
  for (const member of draft.members) {
    const name = member.name.toLowerCase()
    if (names.has(name)) {
      throw new InvalidArgumentError(
        `Use a different name for each bot. “${member.name}” is repeated.`
      )
    }
    names.add(name)
    if (
      !agents.includes(member.agent) ||
      unavailable[member.agent] ||
      !canUseTeamPermission(member.agent, member.tools)
    ) {
      throw new InvalidArgumentError(
        member.tools === 'reply-only'
          ? `Choose Claude for “${member.name}”. Reply-only roles need an agent that disables tools before launch.`
          : `Choose an available agent for “${member.name}” that supports Ask permissions.`
      )
    }
    const options = botLaunchSeedOptions(member.launch) ?? {}
    const supported = supportedStructuredSeedOptions(member.agent, options)
    if (
      Object.keys(member.launch?.options ?? {}).some(
        (key) => key === 'model' || !(key in supported)
      )
    ) {
      throw new InvalidArgumentError(
        `Review the model options for “${member.name}”. This agent does not support one of them.`
      )
    }
  }
}
