// @protected-copy scope=file
import { BotTeamPicturePreview } from './BotTeamPicturePreview'
import { useTranslate } from '@/i18n/use-translate'
import { CODEX_PROJECT_GROUP_SCOPE_MINIMUM_VERSION } from '../../../../../shared/agent-launch/startup/codex-cli-installation'
import { tuiAgentDisplayName } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import {
  isSingleBotDeployment,
  isCustomBotTeam,
  type BotTeamReview
} from '../../../../../shared/bots/bot-team-deployment'
import { isAgentChatPermissionMode } from '../../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { nativeChatPermissionModeLabel } from '@/components/native-chat/session/options/controls/native-chat-permission-mode-labels'
import { lookAroundEveryLabel } from '../../../../../shared/bots/bot-look-around-every-label'
import type { BotTeamDestination } from './bot-team-recovery'
import { BotTeamReviewedSkillLink } from './BotTeamReviewedSkillLink'
import { BotTeamAutomationSummary } from './BotTeamAutomationSummary'
import { BotTeamConnectionSummary } from './BotTeamConnectionSummary'

export function BotTeamReviewPanel({
  review,
  destination,
  skillConsent
}: {
  review: BotTeamReview
  destination: BotTeamDestination
  skillConsent: {
    approvedOutsideSkills: readonly string[]
    approveOutsideSkill: (id: string, approved: boolean) => void
  }
}): React.JSX.Element {
  const t = useTranslate()
  const custom = isCustomBotTeam(review.draft.preset)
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
        {!custom ? (
          <p className="text-xs text-muted-foreground">
            {isSingleBotDeployment(review.draft.preset)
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
        ) : (
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.teams.homeScopeProviders',
              'Home Chat project context is available with Claude or Codex {{version}} or later.',
              { version: CODEX_PROJECT_GROUP_SCOPE_MINIMUM_VERSION }
            )}
          </p>
        )}
      </div>
      <ul className="grid gap-3">
        {review.draft.members.map((member) => {
          const permission = review.permissions?.[member.id]
          const preferences = member.preferences
          const placement = (field: 'home' | 'sidebar') => {
            if (preferences?.[field] === 'target') {
              return destination.project
            }
            if (preferences?.[field] === 'choose') {
              const target = field === 'home' ? member.homeTarget : member.sidebarTarget
              if (target) {
                const path = target.parentPath ?? target.defaultWorkingDirectory
                return path ? `${target.name} · ${path}` : target.name
              }
            }
            return t('bots.teams.unassigned', 'Unassigned')
          }
          return (
            <li key={member.id} className="grid min-w-0 gap-1 rounded-md border p-3">
              <h4 className="flex items-center gap-2 text-sm font-semibold break-words">
                {member.presentation?.picture ? (
                  <BotTeamPicturePreview picture={member.presentation.picture} />
                ) : null}
                <span className="min-w-0">{member.name}</span>
              </h4>
              <p className="text-xs text-muted-foreground break-words">
                {[
                  tuiAgentDisplayName(member.agent),
                  member.launch?.model ?? t('bots.teams.modelDefault', 'Default model'),
                  member.tools === 'reply-only'
                    ? t('bots.teams.replyOnly', 'Reply only · no tools')
                    : custom
                      ? isAgentChatPermissionMode(permission)
                        ? nativeChatPermissionModeLabel(permission, t)
                        : t('bots.teams.providerPermission', 'Agent-managed permissions')
                      : t('bots.teams.ask', 'Ask')
                ].join(' · ')}
              </p>
              {custom ? (
                <ul className="grid gap-1 text-xs text-muted-foreground">
                  <li>
                    {t('bots.teams.reviewHome', 'Home Chat · {{group}}', {
                      group: placement('home')
                    })}
                  </li>
                  <li>
                    {t('bots.teams.reviewSidebar', 'Sidebar · {{group}}', {
                      group: placement('sidebar')
                    })}
                  </li>
                  {member.assets?.skills
                    ?.filter(({ kind }) => kind === 'bundled')
                    .map(({ name }) => (
                      <li key={name} className="break-words">
                        {t('bots.teams.assetsReviewInstall', 'Install Skill · {{name}}', { name })}
                      </li>
                    ))}
                  {review.skillLinks
                    ?.filter(({ roleId }) => roleId === member.id)
                    .map((link) => (
                      <BotTeamReviewedSkillLink
                        key={link.id}
                        link={link}
                        checked={skillConsent.approvedOutsideSkills.includes(link.id)}
                        onChange={skillConsent.approveOutsideSkill}
                      />
                    ))}
                  {member.assets?.starter?.map(({ path }) => (
                    <li key={path} className="break-words">
                      {t('bots.teams.assetsReviewStarter', 'Copy starter document · {{name}}', {
                        name: path
                      })}
                    </li>
                  ))}
                  {preferences?.routeWorkersByTaskWorkspace ? (
                    <li>{t('bots.teams.routeWorkers', 'Route workers by task workspace')}</li>
                  ) : null}
                  {preferences?.lookAround?.on ? (
                    <li className="break-words">
                      {t('bots.teams.reviewLookAround', 'Look around · {{frequency}}', {
                        frequency: lookAroundEveryLabel(preferences.lookAround.every, t)
                      })}
                      {preferences.lookAround.weekdaysOnly
                        ? ` · ${t('bots.teams.weekdaysOnly', 'Weekdays only')}`
                        : ''}
                      {preferences.lookAround.focus ? ` · ${preferences.lookAround.focus}` : ''}
                    </li>
                  ) : null}
                  {preferences?.tidyUp?.on ? (
                    <li>
                      {t('bots.teams.reviewMemory', 'Memory upkeep · {{frequency}}', {
                        frequency:
                          preferences.tidyUp.every === 'night'
                            ? t('bots.teams.memoryNightly', 'Nightly')
                            : t('bots.teams.memoryWeekly', 'Weekly')
                      })}
                    </li>
                  ) : null}
                </ul>
              ) : null}
              {member.connections ? (
                <BotTeamConnectionSummary requirements={member.connections} />
              ) : null}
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
              {member.presentation?.intro ? (
                <div className="grid gap-1 text-xs text-muted-foreground">
                  <span className="font-medium">{t('bots.teams.intro', 'Introduction note')}</span>
                  <p className="whitespace-pre-wrap break-words">{member.presentation.intro}</p>
                </div>
              ) : null}
              <p className="text-sm whitespace-pre-wrap break-words">{member.purpose}</p>
              <p className="text-xs whitespace-pre-wrap break-words text-muted-foreground">
                {member.soul}
              </p>
            </li>
          )
        })}
      </ul>
      {review.draft.automations?.length ? (
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">
            {t('bots.teams.automationRules', 'Automation rules')}
          </h3>
          {review.draft.automations.map((rule) => (
            <div key={rule.id} className="rounded-md border p-3">
              <BotTeamAutomationSummary
                rule={rule}
                memberName={review.draft.members.find(({ id }) => id === rule.roleId)?.name}
              />
            </div>
          ))}
        </section>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {custom
          ? t(
              'bots.teams.customSafety',
              'Deployment creates the Bots without sending a message. New connections and automations require their own setup.'
            )
          : t(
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
