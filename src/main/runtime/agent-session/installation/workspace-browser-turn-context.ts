import { WORKSPACE_BROWSER_GUIDANCE } from '../../../../shared/browser/automation/workspace-browser-guidance'
import { BoundedMap } from '../../../../shared/collections/bounded-map'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type {
  StructuredAgentSessionTurnContext,
  StructuredAgentSessionTurnContextPlan
} from '../../../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { agentSessionInstructionsContext } from '../records/agent-session-instructions-receipt'

export function withWorkspaceBrowserTurnContext(
  getWebSession: (sessionId: string) => AgentSessionRecord | null,
  existing?: StructuredAgentSessionTurnContext
): StructuredAgentSessionTurnContext {
  const delivered = new BoundedMap<string, string>({ maxEntries: 2_000 })

  function contextOf(sessionId: string): string | undefined {
    const record = getWebSession(sessionId)
    return record
      ? `${record.lease.runtimeFence}:${agentSessionInstructionsContext(record)}`
      : undefined
  }

  async function withBrowserGuidance(
    sessionId: string,
    base: Promise<StructuredAgentSessionTurnContextPlan | null> | undefined
  ): Promise<StructuredAgentSessionTurnContextPlan | null> {
    const plan = await base
    const context = contextOf(sessionId)
    if (context === undefined || delivered.get(sessionId) === context) {
      return plan ?? null
    }
    return {
      ...plan,
      text: [plan?.text, `[Orca workspace tools] ${WORKSPACE_BROWSER_GUIDANCE}`]
        .filter(Boolean)
        .join('\n\n'),
      given: (receipt) => {
        plan?.given(receipt)
        if (contextOf(sessionId) === context) {
          delivered.set(sessionId, context)
        }
      }
    }
  }

  return {
    ...existing,
    plan: (sessionId, message, held, clientMessageId) =>
      withBrowserGuidance(sessionId, existing?.plan(sessionId, message, held, clientMessageId)),
    launchUpdate: (sessionId, message, held, clientMessageId) =>
      withBrowserGuidance(
        sessionId,
        existing?.launchUpdate?.(sessionId, message, held, clientMessageId)
      )
  }
}
