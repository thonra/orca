import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStoreKey, useAppStoreFields } from '@/store/use-app-store-keys'
import { useMemo } from 'react'
import { useShallow } from '@/store/shallow'
import { useTranslate } from '@/i18n/use-translate'
import {
  selectExecutionHostDisplayLabel,
  hostDisplayLabelKeys
} from '@/runtime/hosts/display/execution-host-display-label'
import {
  botProjectGroupKey,
  projectGroupRef,
  type BotProjectGroupRef
} from '../../../../shared/bots/bot-project-groups'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { ProjectGroup } from '../../../../shared/project/groups/project-group-types'

export type BotProjectGroupOption = {
  key: string
  label: string
  detail?: string
  value: BotProjectGroupRef
  group: ProjectGroup
  hostLabel: string
}

export function useBotProjectGroupOptions(unavailableHost?: ExecutionHostId): {
  options: BotProjectGroupOption[]
  fallbackHostLabel?: string
} {
  const t = useTranslate()
  const groups = useAppStoreKey('projectGroups')
  const rows = useMemo(
    () =>
      groups
        .map((group) => ({ group, ref: projectGroupRef(group) }))
        .sort(
          (a, b) =>
            a.group.name.localeCompare(b.group.name) ||
            a.group.createdAt - b.group.createdAt ||
            a.group.id.localeCompare(b.group.id)
        ),
    [groups]
  )
  const hostIds = useMemo(
    () => [...new Set(rows.map(({ ref }) => ref.hostId).concat(unavailableHost ?? []))],
    [rows, unavailableHost]
  )
  const runtimeStatusByEnvironmentId = useRuntimeStatusByEnvironmentId()
  const hostNames = useAppStoreFields(
    hostDisplayLabelKeys,
    useShallow((s) =>
      hostIds.map((host) =>
        selectExecutionHostDisplayLabel({ ...s, runtimeStatusByEnvironmentId }, host, { t })
      )
    )
  )
  const options = useMemo(() => {
    const labels = new Map(hostIds.map((host, index) => [host, hostNames[index]]))
    const counts = new Map<string, number>()
    const perHostCounts = new Map<string, number>()
    const siblings = new Map(rows.map(({ ref, group }) => [botProjectGroupKey(ref), group.name]))
    for (const { group, ref } of rows) {
      counts.set(group.name, (counts.get(group.name) ?? 0) + 1)
      const key = botProjectGroupKey({ hostId: ref.hostId, id: group.name })
      perHostCounts.set(key, (perHostCounts.get(key) ?? 0) + 1)
    }
    const grouped = rows.map(({ group, ref }): BotProjectGroupOption => {
      const key = botProjectGroupKey(ref)
      const duplicate = (counts.get(group.name) ?? 0) > 1
      const sameHost =
        (perHostCounts.get(botProjectGroupKey({ hostId: ref.hostId, id: group.name })) ?? 0) > 1
      const parent =
        group.parentGroupId &&
        siblings.get(botProjectGroupKey({ hostId: ref.hostId, id: group.parentGroupId }))
      const host =
        duplicate || ref.hostId !== LOCAL_EXECUTION_HOST_ID ? labels.get(ref.hostId) : undefined
      return {
        key,
        label: group.name,
        value: ref,
        group,
        hostLabel: labels.get(ref.hostId) ?? ref.hostId,
        detail:
          [host, sameHost && (group.parentPath ?? group.defaultWorkingDirectory ?? parent)]
            .filter(Boolean)
            .join(' · ') || undefined
      }
    })
    const duplicates = new Map<string, number>()
    for (const option of grouped) {
      const key = JSON.stringify([option.label, option.detail])
      duplicates.set(key, (duplicates.get(key) ?? 0) + 1)
    }
    const positions = new Map<string, number>()
    return grouped.map((option) => {
      const key = JSON.stringify([option.label, option.detail])
      if ((duplicates.get(key) ?? 0) < 2) {
        return option
      }
      const number = (positions.get(key) ?? 0) + 1
      positions.set(key, number)
      return {
        ...option,
        detail: t('bots.projectGroup.duplicate', '{{host}} · Group {{number}}', {
          host: option.detail,
          number
        })
      }
    })
  }, [rows, hostIds, hostNames, t])

  return {
    options,
    fallbackHostLabel: unavailableHost ? hostNames[hostIds.indexOf(unavailableHost)] : undefined
  }
}
