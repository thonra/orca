// @protected-copy scope=file
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotTeamAutomationRule } from '../../../../../shared/bots/bot-team-automation-rules'
import { BotTeamAutomationSummary } from './BotTeamAutomationSummary'

function setupInstructions(rule: BotTeamAutomationRule): string {
  return JSON.stringify(
    {
      name: rule.title,
      prompt: rule.prompt,
      schedule: rule.schedule,
      timezone: rule.timezone,
      events: rule.events?.map(({ id: _draftId, ...event }) => event),
      runsIn: rule.runsIn,
      results: rule.results,
      letBotReact: rule.wake,
      agentSetup: rule.agentSetup,
      enabled: false
    },
    null,
    2
  )
}

export function BotTeamAutomationDrafts({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const rules = bot.presetAutomationDrafts
  if (!rules?.length) {
    return null
  }
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium">
        {t('bots.teams.automationDeploymentDrafts', 'Automation drafts')}
      </h3>
      {rules.map((rule) => (
        <details key={rule.id} className="rounded-md border px-3 py-2">
          <summary className="cursor-pointer text-sm font-medium">{rule.title}</summary>
          <div className="mt-2 grid gap-2">
            <BotTeamAutomationSummary rule={rule} />
            <Button
              className="justify-self-start"
              variant="outline"
              size="sm"
              onClick={() => {
                const intro = t(
                  'bots.teams.automationBindingChatDraft',
                  'Help me configure this automation for this Bot. Ask me to choose the actual event sources, accounts, and output destinations before creating it. Save it paused and wait for my confirmation before enabling it.'
                )
                const conditions = rule.events?.some(
                  ({ requiresConditionSetup }) => requiresConditionSetup
                )
                  ? t(
                      'bots.teams.webhookConditionSetupInstructions',
                      'Re-enter the omitted webhook conditions with me. Ask me to confirm the full set of conditions before creating the paused webhook.'
                    )
                  : null
                void openBotHomeTab(bot, {
                  draft: [intro, conditions, setupInstructions(rule)].filter(Boolean).join('\n\n')
                })
              }}
            >
              {t('bots.teams.automationOpenBindingChat', 'Set up in Bot Home')}
            </Button>
          </div>
        </details>
      ))}
    </section>
  )
}
