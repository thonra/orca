import { createHash } from 'node:crypto'
import type {
  AgentSessionExecutionLocation,
  AgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentJournalMessageItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { BoundedMap } from '../../../../shared/collections/bounded-map'
import { withTimeoutResult } from '../../../../shared/concurrency/promise-timeout-fallback'
import type { WorkspaceChildWorktreeList } from '../../../../shared/worktree/catalog/workspace-child-worktrees'
import type {
  StructuredAgentSessionTurnContext,
  StructuredAgentSessionTurnContextPlan
} from '../../../native-chat/agent-session-wire/structured-agent-session-turn-context'
import { agentSessionInstructionsContext } from '../records/agent-session-instructions-receipt'

const WORKTREE_LOOKUP_TIMEOUT_MS = 1_500

const LOOKUP_HINT =
  'Use the execution host and selector to locate a checkout. Refresh with `orca worktree children --json`. Inspect the current Git state when a project has multiple candidate checkouts or the task calls for a specific branch or branch change.'

function describeChildren(list: WorkspaceChildWorktreeList | null): string {
  if (!list || list.status === 'unavailable') {
    return `Orca could not verify the current workspace’s direct child worktrees. ${LOOKUP_HINT}`
  }
  const coverage = list.status === 'partial' ? 'partial' : 'complete for this Orca instance'
  const checkouts = list.worktrees.map(({ name, project, executionHostId, path, selector }) => ({
    name,
    project,
    executionHostId,
    path,
    selector
  }))
  return [
    `Orca’s current direct child worktrees for this workspace (${coverage}). This replaces earlier worktree lists.`,
    JSON.stringify(checkouts),
    LOOKUP_HINT
  ].join('\n')
}

function conversationContext(record: AgentSessionRecord): string {
  return JSON.stringify([record.location, agentSessionInstructionsContext(record)])
}

export function withWorkspaceChildWorktreeContext(
  deps: {
    getRecord: (sessionId: string) => AgentSessionRecord | null
    listChildren: (location: AgentSessionExecutionLocation) => Promise<WorkspaceChildWorktreeList>
  },
  existing?: StructuredAgentSessionTurnContext
): StructuredAgentSessionTurnContext {
  const delivered = new BoundedMap<string, string>({ maxEntries: 2_000 })

  async function workspacePlan(
    sessionId: string
  ): Promise<StructuredAgentSessionTurnContextPlan | null> {
    const record = deps.getRecord(sessionId)
    if (!record) {
      return null
    }
    const context = conversationContext(record)
    const read = await withTimeoutResult(
      Promise.resolve().then(() => deps.listChildren(record.location)),
      WORKTREE_LOOKUP_TIMEOUT_MS
    )
    const text = describeChildren(read.ok ? read.value : null)
    const key = createHash('sha256').update(context).update('\0').update(text).digest('hex')
    const stillCurrent = (): boolean => {
      const current = deps.getRecord(sessionId)
      return !!current && conversationContext(current) === context
    }
    if (!stillCurrent() || delivered.get(sessionId) === key) {
      return null
    }
    return {
      text,
      given: () => {
        if (stillCurrent()) {
          delivered.set(sessionId, key)
        }
      }
    }
  }

  async function combine(
    sessionId: string,
    message: AgentJournalMessageItem | undefined,
    base: Promise<StructuredAgentSessionTurnContextPlan | null> | undefined
  ): Promise<StructuredAgentSessionTurnContextPlan | null> {
    if (
      message?.role !== 'user' ||
      message.from ||
      message.origin ||
      message.connectorClaim ||
      message.typedBy?.by === 'agent'
    ) {
      return base ?? null
    }
    const [other, workspace] = await Promise.all([base, workspacePlan(sessionId)])
    if (!other) {
      return workspace
    }
    if (!workspace) {
      return other
    }
    return {
      ...other,
      text: [other.text, workspace.text].filter(Boolean).join('\n\n'),
      given: (receipt) => {
        other.given(receipt)
        workspace.given(receipt)
      }
    }
  }

  return {
    ...existing,
    plan: (sessionId, message, held, clientMessageId) =>
      combine(sessionId, message, existing?.plan(sessionId, message, held, clientMessageId)),
    launchUpdate: (sessionId, message, held, clientMessageId) =>
      combine(
        sessionId,
        message,
        existing?.launchUpdate?.(sessionId, message, held, clientMessageId)
      )
  }
}
