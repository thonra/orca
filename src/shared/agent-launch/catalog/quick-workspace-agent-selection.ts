import type { TuiAgent } from './tui-agent'
import { isTuiAgent } from './tui-agent-config'
import { isTuiAgentEnabled } from './tui-agent-selection'

/** A saved agent can open as a chat even when its CLI is absent. */
export function pickQuickWorkspaceAgent(
  preferred: TuiAgent | 'blank' | null | undefined,
  detectedAgentIds: Iterable<TuiAgent> | null,
  disabledTuiAgents?: Iterable<unknown> | null,
  offeredAgentIds?: ReadonlySet<TuiAgent> | null,
  chosenUsable?: (agent: TuiAgent) => boolean
): TuiAgent | null {
  if (!isTuiAgent(preferred) || !isTuiAgentEnabled(preferred, disabledTuiAgents)) {
    return null
  }
  return detectedAgentIds === null ||
    hasDetectedAgent(detectedAgentIds, preferred) ||
    offeredAgentIds?.has(preferred) ||
    chosenUsable?.(preferred)
    ? preferred
    : null
}

function hasDetectedAgent(detectedAgentIds: Iterable<TuiAgent>, agent: TuiAgent): boolean {
  if (detectedAgentIds instanceof Set) {
    return detectedAgentIds.has(agent)
  }
  for (const detectedAgentId of detectedAgentIds) {
    if (detectedAgentId === agent) {
      return true
    }
  }
  return false
}

function isQuickWorkspaceAgentAvailable(
  agent: TuiAgent,
  detectedAgentIds: Iterable<TuiAgent> | null,
  disabledTuiAgents?: Iterable<unknown> | null
): boolean {
  if (!isTuiAgentEnabled(agent, disabledTuiAgents)) {
    return false
  }
  return detectedAgentIds === null || hasDetectedAgent(detectedAgentIds, agent)
}

export function resolveQuickWorkspaceAgentSelection({
  quickAgentOverride,
  preferredQuickAgent,
  detectedAgentIds,
  disabledTuiAgents,
  offeredAgentIds,
  selectedChoiceUnresolved = false
}: {
  offeredAgentIds?: ReadonlySet<TuiAgent> | null
  selectedChoiceUnresolved?: boolean
  quickAgentOverride: TuiAgent | null | undefined
  preferredQuickAgent: TuiAgent | null
  detectedAgentIds: Iterable<TuiAgent> | null
  disabledTuiAgents?: Iterable<unknown> | null
}): {
  quickAgent: TuiAgent | null
  quickAgentOverride: TuiAgent | null | undefined
} {
  if (quickAgentOverride === undefined || quickAgentOverride === null) {
    return {
      quickAgent: quickAgentOverride === undefined ? preferredQuickAgent : null,
      quickAgentOverride
    }
  }
  if (
    isTuiAgentEnabled(quickAgentOverride, disabledTuiAgents) &&
    (selectedChoiceUnresolved ||
      offeredAgentIds?.has(quickAgentOverride) ||
      isQuickWorkspaceAgentAvailable(quickAgentOverride, detectedAgentIds, disabledTuiAgents))
  ) {
    return { quickAgent: quickAgentOverride, quickAgentOverride }
  }
  return { quickAgent: preferredQuickAgent, quickAgentOverride: preferredQuickAgent }
}
