import type { BotLaunch } from '../../shared/bots/bot-launch'
import { redactBotText, scanBotText } from '../../shared/bots/bot-text-scan'
import { InvalidArgumentError } from '../runtime/rpc/core'

export function assertPortableTeamText(...fields: string[]): void {
  if (
    fields.some(
      (field) =>
        redactBotText(field).leftOut > 0 || scanBotText(field).some(({ kind }) => kind === 'secret')
    )
  ) {
    throw new InvalidArgumentError('Remove credentials from the team configuration and try again.')
  }
}

export function assertPortableTeamLaunch(launch?: BotLaunch): void {
  if (launch) {
    assertPortableTeamText(launch.model ?? '', ...Object.entries(launch.options ?? {}).flat())
  }
}
