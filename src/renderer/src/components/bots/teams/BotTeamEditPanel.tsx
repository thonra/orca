import { ChevronDown } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import type {
  BotTeamDraft,
  BotTeamMemberDraft
} from '../../../../../shared/bots/bot-team-deployment'
import type { BotProjectGroupRef } from '../../../../../shared/bots/bot-project-groups'
import type { BotTeamRole } from '../../../../../shared/bots/bot-team-presets'
import { BotProjectGroupPicker } from '../BotProjectGroupPicker'
import type { BotAgentMenu } from '../use-bot-agent-choices'
import { BotTeamRoleFields } from './BotTeamRoleFields'

export type Team = {
  preset: BotTeamDraft['preset']
  name: string
  roles: readonly BotTeamRole[]
  reason?: string
}

export function BotTeamEditPanel({
  team,
  project,
  members,
  menu,
  hostLabel,
  pairedHost,
  usableHost,
  ready,
  checking,
  onName,
  onProject,
  onMember
}: {
  team: Team
  project: BotProjectGroupRef | null
  members: readonly BotTeamMemberDraft[]
  menu: BotAgentMenu
  hostLabel: string
  pairedHost: boolean
  usableHost: boolean
  ready: boolean
  checking: boolean
  onName: (name: string) => void
  onProject: (project: BotProjectGroupRef) => void
  onMember: (member: BotTeamMemberDraft) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="grid gap-4" inert={checking}>
      {team.reason ? <p className="text-sm text-muted-foreground">{team.reason}</p> : null}
      {team.preset !== 'single' ? (
        <div className="grid gap-1">
          <Label htmlFor="bot-team-name">{t('bots.teams.groupName', 'Bot group name')}</Label>
          <Input
            id="bot-team-name"
            maxLength={BOT_NAME_MAX_LENGTH}
            value={team.name}
            onChange={(event) => onName(event.target.value)}
          />
        </div>
      ) : null}
      <div className="grid gap-1">
        <Label>{t('bots.projectGroup.field', 'Project group')}</Label>
        <BotProjectGroupPicker
          required
          value={project ?? 'default'}
          onChange={(next) => {
            if (typeof next === 'object') {
              onProject(next)
            }
          }}
        />
        {team.preset !== 'single' ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.teams.roomProjectScope',
              'This group places the room in the Bots sidebar. Set each member’s Home Chat project group in that Bot’s settings.'
            )}
          </p>
        ) : null}
        {project ? (
          <p className="text-xs text-muted-foreground">
            {pairedHost
              ? t(
                  'bots.teams.pairedOwner',
                  'Open Orca on {{computer}} to review and deploy this team.',
                  { computer: hostLabel }
                )
              : usableHost
                ? t('bots.teams.host', 'Runs on {{computer}}', { computer: hostLabel })
                : t(
                    'bots.teams.unsupportedHost',
                    'This computer does not support preset team deployment. Choose a different project group.'
                  )}
          </p>
        ) : null}
        {project && usableHost && menu.model.state === 'settled' && !ready ? (
          <p className="text-xs text-muted-foreground">
            {t('bots.teams.noAgents', 'Set up an agent that supports Ask on this computer.')}
          </p>
        ) : null}
      </div>
      <div className="grid gap-2">
        {members.map((member, index) => (
          <details key={member.id} className="group rounded-md border">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-sm font-medium break-words">
              <ChevronDown className="size-4 shrink-0 -rotate-90 group-open:rotate-0" aria-hidden />
              {member.name || team.roles[index].name}
            </summary>
            <BotTeamRoleFields
              member={member}
              menu={menu}
              toolsLocked={team.roles[index].toolsLocked === true}
              onChange={onMember}
            />
          </details>
        ))}
      </div>
    </div>
  )
}
