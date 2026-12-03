import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from 'lucide-react'
import type { BotTeamSnapshotSource } from './use-bot-team-library'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import { BOT_GROUP_MAX_MEMBERS } from '../../../../../shared/bots/bot-group-record-schema'
import {
  requiresAskTeamRole,
  type BotTeamPresetId
} from '../../../../../shared/bots/bot-team-presets'
import type {
  BotTeamPresetConfig,
  BotTeamPresetMember
} from '../../../../../shared/bots/bot-team-library'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import type { BotAgentMenu } from '../use-bot-agent-choices'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import { BotTeamRoleFields } from './BotTeamRoleFields'
import type { BotTeamMemberTargets } from './BotTeamMemberPreferences'

export function BotTeamEditPanel({
  config,
  single,
  flexible,
  preset,
  menu,
  destinations,
  memberTargets,
  snapshotSources,
  onMcpReviewed,
  onMemberTargets,
  onChange
}: {
  config: BotTeamPresetConfig
  single?: boolean
  flexible?: boolean
  preset?: BotTeamPresetId
  menu: BotAgentMenu
  destinations?: readonly BotProjectGroupOption[]
  memberTargets: Readonly<Record<string, BotTeamMemberTargets>>
  snapshotSources?: Readonly<Record<string, BotTeamSnapshotSource>>
  onMcpReviewed: (id: string) => void
  onMemberTargets: (id: string, targets: BotTeamMemberTargets) => void
  onChange: (config: BotTeamPresetConfig) => void
}): React.JSX.Element {
  const t = useTranslate()
  const updateMembers = (members: BotTeamPresetMember[]): void => onChange({ ...config, members })
  const move = (index: number, other: number): void => {
    const next = [...config.members]
    ;[next[index], next[other]] = [next[other], next[index]]
    updateMembers(next)
  }
  return (
    <div className="grid gap-4">
      {!single ? (
        <div className="grid gap-1">
          <Label htmlFor="bot-team-name">{t('bots.teams.presetName', 'Team name')}</Label>
          <Input
            id="bot-team-name"
            maxLength={BOT_NAME_MAX_LENGTH}
            value={config.name}
            onChange={(event) => onChange({ ...config, name: event.target.value })}
          />
        </div>
      ) : null}
      <div className="grid gap-2">
        {config.members.map((member, index) => (
          <details key={member.id} className="group rounded-md border">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-sm font-medium break-words">
              <ChevronDown className="size-4 shrink-0 -rotate-90 group-open:rotate-0" aria-hidden />
              {member.name || t('bots.teams.unnamedMember', 'New Bot')}
              {snapshotSources?.[member.id]?.mcpChoices ? (
                <span className="ml-auto text-xs text-muted-foreground">
                  {t('bots.teams.connectionsChooseMcp', 'Choose MCP names')}
                </span>
              ) : null}
            </summary>
            <BotTeamRoleFields
              member={member}
              menu={menu}
              destinations={destinations}
              targets={memberTargets[member.id]}
              assetSource={snapshotSources?.[member.id]?.assets}
              mcpChoices={snapshotSources?.[member.id]?.mcpChoices}
              askLocked={requiresAskTeamRole(preset, member.id)}
              onMcpReviewed={() => onMcpReviewed(member.id)}
              onTargets={(targets) => onMemberTargets(member.id, targets)}
              onChange={(next) =>
                updateMembers(config.members.map((row) => (row.id === next.id ? next : row)))
              }
            />
            {!single || flexible ? (
              <div className="flex flex-wrap gap-1 px-3 pb-3">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  <ArrowUp />
                  {t('bots.teams.moveUp', 'Move up')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={index === config.members.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  <ArrowDown />
                  {t('bots.teams.moveDown', 'Move down')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    updateMembers(config.members.filter((row) => row.id !== member.id))
                  }
                >
                  <X />
                  {t('bots.teams.removeMember', 'Remove Bot')}
                </Button>
              </div>
            ) : null}
          </details>
        ))}
      </div>
      {!single || flexible ? (
        <Button
          className="justify-self-start"
          variant="outline"
          disabled={config.members.length >= BOT_GROUP_MAX_MEMBERS}
          onClick={() =>
            updateMembers([
              ...config.members,
              { id: createNonSecureContextUuid(), name: '', purpose: '', soul: '' }
            ])
          }
        >
          <Plus />
          {t('bots.teams.addMember', 'Add Bot')}
        </Button>
      ) : null}
    </div>
  )
}
