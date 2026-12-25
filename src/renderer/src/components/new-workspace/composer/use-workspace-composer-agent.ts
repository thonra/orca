import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useComposerAgentPreferences } from './use-composer-agent-preferences'
import { useCallback, useState } from 'react'
import type { UseComposerStateResult } from '@/hooks/useComposerState'
import type { AgentLaunchSurface } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import { resolveAgentLaunchOwner } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { agentChoicePending } from '@/lib/agent-session/launch/inventory/host-chat-program'
import { useAgentsOfferedForLaunch } from '@/lib/agent-session/launch/inventory/host-chat-program-acquisition'
import {
  composerLaunchWorkspace,
  quickWorkspacePickerInputs
} from '@/lib/workspace/creation/quick-workspace-agent-selection'
import { readWorkspaceCreationAgentSettings } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { useAppStore } from '@/store/index'
import { useAgentMenuObservation } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import {
  pickQuickWorkspaceAgent,
  resolveQuickWorkspaceAgentSelection
} from '../../../../../shared/agent-launch/catalog/quick-workspace-agent-selection'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ComposerModalData } from './composer-modal-data'

type AgentPick = Omit<NonNullable<ComposerModalData['recovery']>, 'note'>

export function useWorkspaceComposerAgent(
  cardProps: UseComposerStateResult['cardProps'],
  recovery: ComposerModalData['recovery'],
  agentSettingsOpen: boolean
) {
  const [override, setOverride] = useState<TuiAgent | null | undefined>(recovery?.agent)
  const [pick, setPick] = useState<AgentPick>(recovery ?? {})
  const workspace = cardProps.agentRows?.target.workspace ?? composerLaunchWorkspace(cardProps)
  const { detectedAgentIds } = cardProps
  const offeredAgentIds = useAgentsOfferedForLaunch(workspace, detectedAgentIds)
  const detected = detectedAgentIds ? [...detectedAgentIds] : null
  const choicePending = (agent: TuiAgent): boolean =>
    agentChoicePending(useAppStore.getState(), agent, workspace, detected)
  const observation = useAgentMenuObservation(
    cardProps.agentRows?.target ?? null,
    Boolean(cardProps.agentRows) && !agentSettingsOpen,
    cardProps.agentRows?.detectionTarget
  )
  const settings = useAppStoreKey('settings')
  const agentPreferences = useComposerAgentPreferences(observation, settings)
  const { preferences, contextKey, selectionFor } = observation
  const { disabledTuiAgents } = preferences
  const preferred = pickQuickWorkspaceAgent(
    preferences,
    detectedAgentIds,
    disabledTuiAgents,
    offeredAgentIds
  )
  // Detection can briefly omit the picked CLI; selectionFor blocks Create until it returns.
  const pickedForTarget = pick.agent === override && pick.contextKey === contextKey
  // Derived, never stored: a fallback must not erase the pick.
  const { quickAgent: agent, quickAgentOverride: validOverride } =
    resolveQuickWorkspaceAgentSelection({
      quickAgentOverride: override,
      preferredQuickAgent: preferred,
      detectedAgentIds,
      offeredAgentIds,
      keepUnavailableOverride: pickedForTarget || Boolean(override && choicePending(override)),
      disabledTuiAgents
    })
  const chipAgentIds =
    offeredAgentIds &&
    new Set([...offeredAgentIds, ...(agent && choicePending(agent) ? [agent] : [])])
  const matchesPick = Boolean(validOverride && pick.agent === agent)
  const draft = matchesPick && pick.contextKey === contextKey ? pick.draft : undefined
  const surface = matchesPick ? pick.surface : undefined
  const selection = selectionFor(agent, surface)
  const savedBlank =
    preferences.autoLaunchAgentOnWorkspaceCreate === true && preferences.defaultTuiAgent === 'blank'
  const onPick = useCallback(
    (
      next: TuiAgent | null,
      surface?: AgentLaunchSurface,
      draft?: AgentPickerDraft,
      entry?: AgentPickerEntry
    ) => {
      setOverride(next)
      setPick({ agent: next, surface, draft, entry, contextKey })
    },
    [contextKey]
  )
  const readSubmissionSelection = async () => {
    if (validOverride !== undefined) {
      return {
        agent,
        setupOnly: validOverride === null,
        launchChoice: selection.choice,
        ...quickWorkspacePickerInputs(draft, pick.entry, selection.choice?.executionHostId)
      }
    }
    const latest = await readWorkspaceCreationAgentSettings(useAppStore.getState(), workspace)
    const preferred = pickQuickWorkspaceAgent(
      latest,
      detectedAgentIds,
      latest?.disabledTuiAgents,
      offeredAgentIds
    )
    const current = selectionFor(preferred)
    return {
      agent: current.ready ? preferred : null,
      setupOnly:
        latest?.autoLaunchAgentOnWorkspaceCreate === true && latest.defaultTuiAgent === 'blank',
      launchChoice: current.ready ? current.choice : undefined
    }
  }
  const settingsTarget = (): RuntimeClientTarget => {
    const { executionHostId } = resolveAgentLaunchOwner(useAppStore.getState(), workspace)
    const host = parseExecutionHostId(executionHostId)
    return host?.kind === 'runtime'
      ? { kind: 'environment', environmentId: host.environmentId }
      : { kind: 'local' }
  }
  return {
    agent,
    override: validOverride,
    pick,
    draft,
    surface,
    chipAgentIds,
    selection,
    onPick,
    unselected: validOverride === undefined && !savedBlank,
    agentPreferences,
    model: observation.model,
    hostCapabilities: observation.hostCapabilities,
    hostOnline: observation.hostOnline,
    workspaceKind: workspace.kind,
    contextKey,
    readSubmissionSelection,
    settingsTarget
  }
}
