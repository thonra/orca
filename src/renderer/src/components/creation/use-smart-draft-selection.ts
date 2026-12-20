import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import {
  draftWorkspaceSelector,
  type DraftAgent,
  type DraftGenerationSelection,
  type DraftProjectGroup,
  type DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'

export type DraftContextKind = 'none' | 'workspace' | 'project-group'

export function useSmartDraftSelection({
  agent,
  model,
  targetHost,
  targetKey,
  stop
}: {
  agent?: DraftAgent
  model?: string
  targetHost: ExecutionHostId
  targetKey: string
  stop: () => void
}) {
  const t = useTranslate()
  const [kind, setKind] = useState<DraftContextKind>('none')
  const [workspace, setWorkspace] = useState<DraftWorkspace>()
  const [group, setGroup] = useState<DraftProjectGroup>()
  const [effortPick, setEffortPick] = useState<{ key: string; value?: string }>()
  const scope = JSON.stringify([targetHost, targetKey])
  const previousScope = useRef(scope)
  const effortKey = JSON.stringify([
    agent,
    model,
    kind === 'workspace' && workspace ? draftWorkspaceSelector(workspace) : null
  ])
  const groupPresent = useAppStoreKey(
    'projectGroups',
    (value) =>
      !group ||
      value.filter(
        (row) => row.id === group.groupId && getRepoExecutionHostId(row) === group.executionHostId
      ).length === 1
  )
  const groupProblem = !groupPresent
    ? t('smartDraft.groupUnavailable', 'This project group is unavailable to Smart.')
    : group && group.executionHostId !== LOCAL_EXECUTION_HOST_ID
      ? t('smartDraft.groupHostUnsupported', 'Smart can only use project groups on this computer.')
      : undefined

  useLayoutEffect(() => {
    if (previousScope.current !== scope) {
      previousScope.current = scope
      if (kind !== 'none') {
        stop()
      }
      setKind('none')
      setWorkspace(undefined)
      setGroup(undefined)
      setEffortPick(undefined)
    }
  }, [scope, kind, stop])

  const effort = effortPick?.key === effortKey ? effortPick.value : undefined
  const contextReady =
    kind === 'none' || (kind === 'workspace' ? Boolean(workspace) : Boolean(group && !groupProblem))
  const selection: DraftGenerationSelection | undefined =
    agent && contextReady
      ? {
          agent,
          model,
          effort,
          ...(kind === 'workspace' ? { workspace } : {}),
          ...(kind === 'project-group' ? { projectGroup: group } : {})
        }
      : undefined

  return {
    kind,
    setKind,
    workspace,
    setWorkspace,
    group,
    setGroup,
    groupProblem,
    selection,
    effort,
    setEffort: (value?: string) => setEffortPick({ key: effortKey, value }),
    clearEffort: () => setEffortPick(undefined)
  }
}
