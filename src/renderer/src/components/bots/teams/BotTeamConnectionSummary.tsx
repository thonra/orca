// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import { BOT_CONNECTOR_NAMES } from '../../../../../shared/bots/bot-templates'
import type { BotTeamConnectionRequirements } from '../../../../../shared/bots/bot-team-connection-requirements'

export function BotTeamConnectionSummary({
  requirements
}: {
  requirements: BotTeamConnectionRequirements
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <ul className="grid gap-1 break-words text-xs text-muted-foreground">
      {requirements.connectors?.length ? (
        <li>
          {t('bots.teams.connectionsExpected', 'Set up on this Bot · {{names}}', {
            names: requirements.connectors.map((kind) => BOT_CONNECTOR_NAMES[kind]).join(', ')
          })}
        </li>
      ) : null}
      {requirements.tools?.length ? (
        <li>
          {t('bots.teams.connectionsExpectedMcp', 'MCP servers · {{names}}', {
            names: requirements.tools.join(', ')
          })}
        </li>
      ) : null}
      {requirements.reviewHostTools ? (
        <li>
          {t('bots.teams.connectionsReviewHostTools', 'Review tools from the target computer')}
        </li>
      ) : null}
      {requirements.access ? (
        <li>
          {t('bots.teams.connectionsReviewAccess', 'Who can ask · {{choice}}', {
            choice:
              requirements.access === 'owner'
                ? t('bots.teams.connectionsOwnerOnly', 'Owner only')
                : t('bots.teams.connectionsChoosePeople', 'Choose people after connecting')
          })}
        </li>
      ) : null}
      {requirements.slackReplies ? (
        <li>
          {t('bots.teams.connectionsReviewReplies', 'Slack replies · {{choice}}', {
            choice:
              requirements.slackReplies === 'orca'
                ? t('bots.teams.connectionsOrcaOnly', 'Only in Orca')
                : t('bots.teams.connectionsMirror', 'Review posting replies to Slack')
          })}
        </li>
      ) : null}
    </ul>
  )
}
