// @protected-copy scope=file
import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { nativeChatPermissionModeLabel } from '@/components/native-chat/session/options/controls/native-chat-permission-mode-labels'
import { agentChatPermissionModes } from '../../../../../shared/agent-launch/permissions/agent-chat-permission-support'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import { BOT_PURPOSE_MAX_LENGTH } from '../../../../../shared/bots/bot-proposal'
import type { BotTeamAssetSource } from '../../../../../shared/bots/bot-team-assets'
import {
  BOT_TEAM_SOUL_LIMIT,
  type BotTeamPresetMember
} from '../../../../../shared/bots/bot-team-library'
import { newBotAgent } from '../../../../../shared/bots/bot-agent-choices'
import { BotAgentLaunchPicker } from '../BotAgentLaunchPicker'
import type { BotAgentMenu } from '../use-bot-agent-choices'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import { BotTeamMemberPreferences, type BotTeamMemberTargets } from './BotTeamMemberPreferences'
import { BotTeamMemberAssets } from './BotTeamMemberAssets'
import { BotTeamConnectionFields } from './BotTeamConnectionFields'
import { BotTeamPresentationFields } from './BotTeamPresentationFields'

export function BotTeamRoleFields({
  member,
  menu,
  destinations,
  targets,
  assetSource,
  mcpChoices,
  askLocked,
  onMcpReviewed,
  onTargets,
  onChange
}: {
  member: BotTeamPresetMember
  menu: BotAgentMenu
  destinations?: readonly BotProjectGroupOption[]
  targets?: BotTeamMemberTargets
  assetSource?: BotTeamAssetSource
  mcpChoices?: readonly string[]
  askLocked?: boolean
  onMcpReviewed: () => void
  onTargets: (targets: BotTeamMemberTargets) => void
  onChange: (member: BotTeamPresetMember) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const replyOnly = member.tools === 'reply-only'
  const agent = member.agent ?? newBotAgent(menu.choices, menu.defaultAgent)
  const unavailableMode =
    !replyOnly &&
    agent &&
    member.permissionMode &&
    !agentChatPermissionModes(agent)?.modes.includes(member.permissionMode)
      ? member.permissionMode
      : undefined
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
      <div className="grid min-w-0 gap-1">
        <Label>{t('bots.teams.model', 'Agent and model')}</Label>
        {agent ? (
          <BotAgentLaunchPicker
            model={menu.model}
            choices={
              replyOnly ? menu.choices.filter((choice) => choice === 'claude') : menu.choices
            }
            withPermission={!replyOnly && !askLocked}
            value={{ agent, launch: member.launch, permissionMode: member.permissionMode }}
            onChange={(setup, permissionPicked) =>
              onChange({
                ...member,
                ...setup,
                launch: setup.launch,
                permissionMode:
                  replyOnly || askLocked
                    ? 'ask'
                    : permissionPicked
                      ? setup.permissionMode
                      : member.permissionMode
              })
            }
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            {t('bots.teams.hostAgentDefault', 'Use an agent available at deployment.')}
          </p>
        )}
        {replyOnly ? (
          <p className="text-xs text-muted-foreground">
            {t('bots.teams.replyOnly', 'Reply only · no tools')}
          </p>
        ) : null}
        {askLocked && !replyOnly ? (
          <p className="text-xs text-muted-foreground">
            {t('bots.teams.askLocked', 'Ask · required by this preset')}
          </p>
        ) : null}
        {unavailableMode ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'bots.teams.permissionUnavailable',
              '{{mode}} is unavailable for this agent. Choose another agent or use chat defaults.',
              { mode: nativeChatPermissionModeLabel(unavailableMode, t) }
            )}
          </p>
        ) : null}
      </div>
      <BotTeamMemberPreferences
        agent={agent}
        replyOnly={replyOnly}
        preferences={member.preferences}
        destinations={destinations}
        targets={targets}
        onTargets={onTargets}
        onChange={(preferences) => onChange({ ...member, preferences })}
      />
      <BotTeamPresentationFields
        presentation={member.presentation}
        source={assetSource}
        onChange={(presentation) => onChange({ ...member, presentation })}
      />
      <BotTeamMemberAssets
        agent={agent}
        replyOnly={replyOnly}
        assets={member.assets}
        source={assetSource}
        deploying={destinations !== undefined}
        install={targets?.installBundledSkills === true}
        onInstall={(installBundledSkills) => onTargets({ ...targets, installBundledSkills })}
        onChange={(assets) => {
          if (targets?.installBundledSkills) {
            onTargets({ ...targets, installBundledSkills: false })
          }
          onChange({ ...member, assets })
        }}
      />
      {!replyOnly ? (
        <BotTeamConnectionFields
          value={member.connections}
          mcpChoices={mcpChoices}
          onMcpReviewed={onMcpReviewed}
          onChange={(connections) => onChange({ ...member, connections })}
        />
      ) : null}
    </div>
  )
}
