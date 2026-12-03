import { BotProjectGroupPicker } from '@/components/bots/BotProjectGroupPicker'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { DraftWorkspacePicker } from './DraftWorkspacePicker'
import type { useSmartDraftSelection } from './use-smart-draft-selection'

export function DraftContextPicker({
  selection,
  disabled,
  workspaceTools,
  workspaceUnavailable
}: {
  selection: ReturnType<typeof useSmartDraftSelection>
  disabled: boolean
  workspaceTools: boolean
  workspaceUnavailable?: string
}) {
  const t = useTranslate()
  const { kind, setKind, workspace, setWorkspace, group, setGroup, groupProblem, clearEffort } =
    selection
  return (
    <div className="space-y-2">
      <Select
        value={kind}
        disabled={disabled}
        onValueChange={(value) => {
          if (value === 'none' || value === 'workspace' || value === 'project-group') {
            if (value === 'workspace' || kind === 'workspace') {
              clearEffort()
            }
            setKind(value)
          }
        }}
      >
        <SelectTrigger size="xs" aria-label={t('smartDraft.context', 'Context')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          <SelectItem value="none">{t('smartDraft.permission', 'Draft only')}</SelectItem>
          {workspaceTools || kind === 'workspace' ? (
            <SelectItem value="workspace" disabled={Boolean(workspaceUnavailable)}>
              {t('smartDraft.workspaceScope', 'Workspace')}
              {workspaceUnavailable ? (
                <span className="block max-w-xs text-xs text-muted-foreground">
                  {workspaceUnavailable}
                </span>
              ) : null}
            </SelectItem>
          ) : null}
          <SelectItem value="project-group">
            {t('smartDraft.projectGroupScope', 'Project Group')}
          </SelectItem>
        </SelectContent>
      </Select>
      {kind === 'workspace' ? (
        <>
          <DraftWorkspacePicker
            chosen={workspace}
            disabled={disabled || Boolean(workspaceUnavailable)}
            onChoose={(next) => {
              clearEffort()
              setWorkspace(next)
            }}
          />
          <p className="text-xs text-muted-foreground">
            {workspaceUnavailable ??
              t('smartDraft.workspaceApprovals', 'Workspace tools ask for approval.')}
          </p>
        </>
      ) : null}
      {kind === 'project-group' ? (
        <BotProjectGroupPicker
          value={group ? { id: group.groupId, hostId: group.executionHostId } : 'default'}
          fieldLabel={t('smartDraft.projectGroupScope', 'Project Group')}
          required
          showSelectedDetail
          disabled={disabled}
          onChange={(next) => {
            if (typeof next === 'object') {
              setGroup({ groupId: next.id, executionHostId: next.hostId })
            }
          }}
        />
      ) : null}
      {kind === 'project-group' && groupProblem ? (
        <p role="status" className="text-xs text-muted-foreground">
          {groupProblem}
        </p>
      ) : null}
    </div>
  )
}
