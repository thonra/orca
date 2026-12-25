import type { ReadOnlySessionMode } from '../../../bots/bot-look-around-policy'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { isSmartWorkspaceSession } from './smart-workspace-session'

export type StructuredLaunchReadOnlySources = {
  /** How a session may only read (a bot's look-around or tidy-up); absent or null: it isn't. */
  readOnlySession?: (sessionId: string) => ReadOnlySessionMode | null
  recordReadOnlyMode?: (record: AgentSessionRecord) => ReadOnlySessionMode | null
}

export const pickStructuredLaunchReadOnlySources = ({
  readOnlySession,
  recordReadOnlyMode
}: StructuredLaunchReadOnlySources): StructuredLaunchReadOnlySources => ({
  ...(readOnlySession ? { readOnlySession } : {}),
  ...(recordReadOnlyMode ? { recordReadOnlyMode } : {})
})

/** The record's own limit comes first, then a Smart draft's, then the host's. */
export function structuredLaunchReadOnlyMode(
  sources: StructuredLaunchReadOnlySources,
  record: AgentSessionRecord
): ReadOnlySessionMode | null {
  return (
    sources.recordReadOnlyMode?.(record) ??
    (isSmartWorkspaceSession(record.sessionId)
      ? 'workspace-ask'
      : (sources.readOnlySession?.(record.sessionId) ?? null))
  )
}
