import { useEffect, useState } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import { useTranslate } from '@/i18n/use-translate'
import { Label } from '@/components/ui/label'
import { BOTS_GROUP_PROJECT_PLACEMENT_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { BotGroupProjectPlacement } from '../../../../shared/bots/bot-group-command-schemas'
import { botTeamTargetSnapshot } from '../../../../shared/bots/bot-team-target'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { BotProjectGroupPicker } from './BotProjectGroupPicker'

export function useBotGroupProjectPlacement(
  hostId: ExecutionHostId,
  disabled: boolean,
  group?: BotGroup
) {
  const t = useTranslate()
  const [supported, setSupported] = useState<{ hostId: ExecutionHostId; runtimeId: string }>()
  const [selection, setSelection] = useState<
    BotGroupProjectPlacement & { hostId: ExecutionHostId }
  >()
  useEffect(() => {
    const request = new AbortController()
    void callBotRpc<RuntimeStatus>({ hostId }, 'status.get', undefined, { signal: request.signal })
      .then((status) => {
        if (!request.signal.aborted) {
          setSupported(
            status.capabilities?.includes(BOTS_GROUP_PROJECT_PLACEMENT_RUNTIME_CAPABILITY)
              ? { hostId, runtimeId: status.runtimeId }
              : undefined
          )
        }
      })
      .catch(() => {
        if (!request.signal.aborted) {
          setSupported(undefined)
        }
      })
    return () => request.abort()
  }, [hostId])

  const runtimeId = supported?.hostId === hostId ? supported.runtimeId : undefined
  const changed = Boolean(
    selection && (selection.hostId !== hostId || selection.target?.id !== group?.projectGroupId)
  )
  const placement =
    changed && selection?.hostId === hostId && selection.runtimeId === runtimeId
      ? { runtimeId: selection.runtimeId, target: selection.target }
      : undefined
  const invalid = changed && !placement
  const id = selection ? selection.target?.id : group?.projectGroupId
  const value = invalid ? 'unavailable' : id ? { id, hostId } : 'default'
  return {
    placement,
    error: invalid
      ? t('bots.groups.pickHostProject', 'Choose a project group on this computer, or choose None.')
      : null,
    field:
      runtimeId || (invalid && !group) ? (
        <div className="mt-2 space-y-1">
          <Label>{t('bots.projectGroup.field', 'Project group')}</Label>
          <BotProjectGroupPicker
            value={value}
            hostId={runtimeId ? hostId : null}
            ungroupedLabel={t('bots.groups.noProjectGroup', 'None')}
            disabled={disabled}
            onChange={(_value, project) =>
              setSelection(
                runtimeId
                  ? { hostId, runtimeId, target: project ? botTeamTargetSnapshot(project) : null }
                  : undefined
              )
            }
          />
        </div>
      ) : null
  }
}
