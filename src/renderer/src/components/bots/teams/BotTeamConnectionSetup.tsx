// @protected-copy scope=file
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { botSlackApps, type Bot } from '../../../../../shared/bot-types'
import { openBotConnectorsTab, openBotSettings } from '../bot-settings-open'
import { updateBotReporting } from '../bot-update-reporting'
import { BotTeamConnectionSummary } from './BotTeamConnectionSummary'

export function BotTeamConnectionSetup({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const requirements = bot.presetConnections
  if (!requirements) {
    return null
  }
  const mirror = requirements.slackReplies === 'mirror'
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium">
        {t('bots.teams.connectionsTitle', 'Connections and access')}
      </h3>
      <BotTeamConnectionSummary requirements={requirements} />
      <div className="flex flex-wrap gap-2">
        {requirements.connectors?.length ? (
          <Button variant="outline" size="sm" onClick={() => openBotConnectorsTab(bot)}>
            {t('bots.teams.connectionsOpenConnectors', 'Set up connectors')}
          </Button>
        ) : null}
        {requirements.tools?.length || requirements.reviewHostTools ? (
          <Button variant="outline" size="sm" onClick={() => openBotSettings(bot.id, 'tools')}>
            {t('bots.teams.connectionsOpenTools', 'Review MCP servers')}
          </Button>
        ) : null}
        {requirements.access ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => openBotSettings(bot.id, 'who-can-ask')}
          >
            {t('bots.teams.connectionsOpenAccess', 'Review who can ask')}
          </Button>
        ) : null}
        {requirements.slackReplies && botSlackApps(bot).length && bot.slackMirror !== mirror ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void updateBotReporting(bot, { slackMirror: mirror })}
          >
            {t('bots.teams.connectionsApplySlack', 'Apply Slack reply preference')}
          </Button>
        ) : null}
      </div>
    </section>
  )
}
