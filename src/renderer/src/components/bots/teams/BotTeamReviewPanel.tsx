// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'
import { CODEX_PROJECT_GROUP_SCOPE_MINIMUM_VERSION } from '../../../../../shared/agent-launch/startup/codex-cli-installation'
import { tuiAgentDisplayName } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import type { BotTeamReview } from '../../../../../shared/bots/bot-team-deployment'
import type { BotTeamDestination } from './bot-team-recovery'

export function BotTeamReviewPanel({
  review,
  destination
}: {
  review: BotTeamReview
  destination: BotTeamDestination
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h3 className="font-semibold break-words">{review.draft.name}</h3>
        <p className="text-sm text-muted-foreground break-words">
          {t('bots.teams.destination', '{{project}} on {{computer}}', {
            project: destination.project,
            computer: destination.computer
          })}
        </p>
        {destination.detail ? (
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {destination.detail}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {review.draft.preset === 'single'
            ? t(
                'bots.teams.singleProjectScope',
                'This group is saved for the Bot’s sidebar and Home Chat. Home Chat uses it with Claude or Codex {{version}} or later.',
                { version: CODEX_PROJECT_GROUP_SCOPE_MINIMUM_VERSION }
              )
            : t(
                'bots.teams.roomProjectScope',
                'This group places the room in the Bots sidebar. Set each member’s Home Chat project group in that Bot’s settings.'
              )}
        </p>
      </div>
      <ul className="grid gap-3">
        {review.draft.members.map((member) => (
          <li key={member.id} className="grid min-w-0 gap-1 rounded-md border p-3">
            <h4 className="text-sm font-semibold break-words">{member.name}</h4>
            <p className="text-xs text-muted-foreground break-words">
              {[
                tuiAgentDisplayName(member.agent),
                member.launch?.model ?? t('bots.teams.modelDefault', 'Default model'),
                member.tools === 'reply-only'
                  ? t('bots.teams.replyOnly', 'Reply only · no tools')
                  : t('bots.teams.ask', 'Ask')
              ].join(' · ')}
            </p>
            {member.launch?.options && Object.keys(member.launch.options).length ? (
              <dl className="text-xs text-muted-foreground">
                {Object.entries(member.launch.options).map(([option, value]) => (
                  <div key={option} className="flex flex-wrap gap-x-1 break-all">
                    <dt>{option}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <p className="text-sm whitespace-pre-wrap break-words">{member.purpose}</p>
            <p className="text-xs whitespace-pre-wrap break-words text-muted-foreground">
              {member.soul}
            </p>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {t(
          'bots.teams.safety',
          'Orca app connections, Look around, Tidy-up, and automation triggers start off. Deployment creates the bots without sending them a message.'
        )}
      </p>
      {review.draft.members.some((member) => member.tools === 'reply-only') ? (
        <p className="text-xs text-muted-foreground">
          {t(
            'bots.teams.replyOnlyCompatibility',
            'Creating a reply-only bot makes this profile require a version of Orca that enforces its tool restrictions.'
          )}
        </p>
      ) : null}
    </div>
  )
}
