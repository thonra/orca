// @protected-copy scope=file
import type { BotTeamSnapshotSource } from './use-bot-team-library'
import { useEffect, useRef } from 'react'
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { BOT_NAME_MAX_LENGTH } from '../../../../../shared/bot-types'
import type { BotTeamPresetConfig } from '../../../../../shared/bots/bot-team-library'
import type { BotTeamPresetId } from '../../../../../shared/bots/bot-team-presets'
import type { BotProjectGroupRef } from '../../../../../shared/bots/bot-project-groups'
import { BotProjectGroupPicker } from '../BotProjectGroupPicker'
import type { BotAgentMenu } from '../use-bot-agent-choices'
import type { BotProjectGroupOption } from '../use-bot-project-group-options'
import { BotTeamEditPanel } from './BotTeamEditPanel'
import { BotTeamAutomationRules } from './BotTeamAutomationRules'
import type { BotTeamMemberTargets } from './BotTeamMemberPreferences'

export function BotTeamDialogEditor({
  config,
  deploying,
  flexible,
  preset,
  single,
  busy,
  menu,
  project,
  hostLabel,
  usableHost,
  ready,
  destinations,
  memberTargets,
  snapshotSources,
  onMcpReviewed,
  copyName,
  onProject,
  onCopyName,
  onMemberTargets,
  onChange
}: {
  config: BotTeamPresetConfig
  deploying: boolean
  flexible?: boolean
  preset?: BotTeamPresetId
  single?: boolean
  busy: boolean
  menu: BotAgentMenu
  project: BotProjectGroupRef | null
  hostLabel: string
  usableHost: boolean
  ready: boolean
  destinations: readonly BotProjectGroupOption[]
  memberTargets: Readonly<Record<string, BotTeamMemberTargets>>
  snapshotSources?: Readonly<Record<string, BotTeamSnapshotSource>>
  onMcpReviewed: (id: string) => void
  copyName: string | null
  onProject: (project: BotProjectGroupRef) => void
  onCopyName: (name: string) => void
  onMemberTargets: (id: string, targets: BotTeamMemberTargets) => void
  onChange: (draft: BotTeamPresetConfig) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="grid gap-4" inert={busy}>
      {deploying ? (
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
          {project && !usableHost ? (
            <p className="text-xs text-muted-foreground">
              {t(
                'bots.teams.pairedOwner',
                'Open Orca on {{computer}} to review and deploy this team.',
                { computer: hostLabel }
              )}
            </p>
          ) : null}
          {project && usableHost && menu.model.state === 'settled' && !ready ? (
            <p className="text-xs text-muted-foreground">
              {t('bots.teams.agentNeeded', 'Set up an agent on this computer to deploy.')}
            </p>
          ) : null}
        </div>
      ) : null}
      <BotTeamEditPanel
        config={config}
        flexible={flexible}
        preset={preset}
        single={single}
        menu={menu}
        destinations={deploying ? destinations : undefined}
        memberTargets={memberTargets}
        snapshotSources={snapshotSources}
        onMcpReviewed={onMcpReviewed}
        onMemberTargets={onMemberTargets}
        onChange={onChange}
      />
      <BotTeamAutomationRules config={config} menu={menu} onChange={onChange} />
      {copyName !== null ? (
        <div className="grid gap-1">
          <Label htmlFor="bot-team-copy-name">{t('bots.teams.copyName', 'New preset name')}</Label>
          <Input
            id="bot-team-copy-name"
            maxLength={BOT_NAME_MAX_LENGTH}
            value={copyName}
            onChange={(event) => onCopyName(event.target.value)}
          />
        </div>
      ) : null}
    </div>
  )
}

export function BotTeamDialogHeader({
  reviewing,
  editing,
  deploying
}: {
  reviewing: boolean
  editing: boolean
  deploying: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (reviewing) {
      title.current?.focus()
    }
  }, [reviewing])
  return (
    <DialogHeader>
      <DialogTitle ref={title} tabIndex={-1}>
        {reviewing
          ? t('bots.teams.review', 'Review deployment')
          : editing
            ? t('bots.teams.editTitle', 'Edit team preset')
            : deploying
              ? t('bots.teams.deployTitle', 'Set up team deployment')
              : t('bots.teams.libraryTitle', 'Team presets')}
      </DialogTitle>
      <DialogDescription>
        {reviewing
          ? t(
              'bots.teams.reviewDescription',
              'Check the destination and permissions before deploying.'
            )
          : deploying
            ? t(
                'bots.teams.temporaryEdits',
                'Changes here apply to this deployment. Save as a new preset to reuse them.'
              )
            : editing
              ? t('bots.teams.editDescription', 'Set up the team to use in a future deployment.')
              : t(
                  'bots.teams.description',
                  'Choose a preset or use Smart to suggest a setup for your goal.'
                )}
      </DialogDescription>
    </DialogHeader>
  )
}
