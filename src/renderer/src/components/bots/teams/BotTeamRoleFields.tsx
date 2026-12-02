// @protected-copy scope=file
import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import { BOT_PURPOSE_MAX_LENGTH } from '../../../../../shared/bots/bot-proposal'
import {
  BOT_TEAM_SOUL_LIMIT,
  canUseTeamPermission,
  type BotTeamMemberDraft
} from '../../../../../shared/bots/bot-team-deployment'
import { BotAgentLaunchPicker } from '../BotAgentLaunchPicker'
import type { BotAgentMenu } from '../use-bot-agent-choices'

export function BotTeamRoleFields({
  member,
  toolsLocked,
  menu,
  onChange
}: {
  member: BotTeamMemberDraft
  toolsLocked: boolean
  menu: BotAgentMenu
  onChange: (member: BotTeamMemberDraft) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const choices = menu.choices.filter((agent) => canUseTeamPermission(agent, member.tools))
  return (
    <div className="grid gap-3 px-3 pb-3">
      <div className="grid gap-1">
        <Label htmlFor={`${id}-name`}>{t('bots.teams.botName', 'Bot name')}</Label>
        <Input
          id={`${id}-name`}
          value={member.name}
          maxLength={BOT_NAME_MAX_LENGTH}
          onChange={(event) => onChange({ ...member, name: event.target.value })}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-purpose`}>{t('bots.teams.responsibility', 'Responsibility')}</Label>
        <Textarea
          id={`${id}-purpose`}
          value={member.purpose}
          maxLength={BOT_PURPOSE_MAX_LENGTH}
          rows={2}
          onChange={(event) => onChange({ ...member, purpose: event.target.value })}
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${id}-soul`}>{t('bots.teams.soul', 'SOUL guidance')}</Label>
        <Textarea
          id={`${id}-soul`}
          value={member.soul}
          maxLength={BOT_TEAM_SOUL_LIMIT}
          rows={3}
          onChange={(event) => onChange({ ...member, soul: event.target.value })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1">
          <Label>{t('bots.teams.model', 'Agent and model')}</Label>
          <BotAgentLaunchPicker
            model={menu.model}
            choices={choices}
            value={{ agent: member.agent, launch: member.launch }}
            withPermission={false}
            disabled={choices.length === 0}
            onChange={({ agent, launch }) => onChange({ ...member, agent, launch })}
          />
        </div>
        <div className="grid min-w-0 gap-1">
          <Label htmlFor={`${id}-tools`}>{t('bots.teams.tools', 'Tool access')}</Label>
          <Select
            value={member.tools}
            disabled={toolsLocked}
            onValueChange={(tools) =>
              onChange({ ...member, tools: tools === 'reply-only' ? 'reply-only' : 'ask' })
            }
          >
            <SelectTrigger id={`${id}-tools`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ask">{t('bots.teams.ask', 'Ask')}</SelectItem>
              <SelectItem value="reply-only">
                {t('bots.teams.replyOnly', 'Reply only · no tools')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {member.tools === 'reply-only' &&
      menu.model.state === 'settled' &&
      !choices.includes(member.agent) ? (
        <p className="text-xs text-muted-foreground">
          {choices.length > 0
            ? t('bots.teams.chooseReplyOnlyAgent', 'Choose Claude for this reply-only role.')
            : t('bots.teams.noReplyOnlyAgent', 'Set up Claude to use a reply-only role.')}
        </p>
      ) : null}
    </div>
  )
}
