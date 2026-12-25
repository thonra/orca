import type {
  OrchestrationCallerShowResult,
  OrchestrationPartyLocationResult,
  OrchestrationSessionActiveRunsResult,
  OrchestrationSessionAddressResult
} from '../../../../../shared/orchestration/orchestration-caller-status'
import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../../../../shared/agent-session/identity/orca-session-address'
import { ORCHESTRATION_SESSION_CALLER_ERROR_CODES as CODES } from '../../../../../shared/orchestration/orchestration-session-caller-codes'
import {
  PartyLocationParams,
  SessionAddressParams
} from '../../../../../shared/rpc-contract/orchestration/orchestration-params'
import {
  LOCAL_EXECUTION_HOST_ID,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isStructuredWorkerHandle } from '../../../../../shared/orchestration/workers/structured-worker-handle'
import {
  normalizeWorkspaceSessionKeyToWorkspaceId,
  parseWorkspaceKey
} from '../../../../../shared/workspace/identity/workspace-scope'
import { OrchestrationError } from '../../../orchestration/orchestration-error'
import { activeRunIds } from '../../../orchestration/db/runs/active-runs'
import { localOrchestrationCliCommand } from '../../../orchestration/workers/launch/orchestration-cli-command'
import {
  resolveOrcaSessionParty,
  type OrchestrationSessionParty
} from '../../../orchestration/addressing/orchestration-party'
import { locateOrchestrationParty } from '../../../orchestration/addressing/orchestration-party-location'
import { readAgentSessionRecordStore } from '../../../orchestration/addressing/session-lineage/structured-session-lineage'
import type { z } from 'zod'
import type { OrchestrationDb } from '../../../orchestration/db/orchestration-db'
import type { RpcContext } from '../../core'
import { defineOrchestrationMethod } from './access/orchestration-method-access'
import { workspaceTeammateOf } from '../../../../bots/team-share/agent-workspace-tracker'
import { openClosedWorkerTerminal } from './worker/follow-up/closed-worker-terminal'
import { ensureStructuredHostInstalled } from '../structured-sessions/creation/structured-agent-session-gate'

async function locateParty(
  params: z.infer<typeof PartyLocationParams>,
  ctx: RpcContext
): Promise<OrchestrationPartyLocationResult> {
  let records: ReturnType<typeof readAgentSessionRecordStore> = null
  try {
    await ensureStructuredHostInstalled(ctx)
    records = readAgentSessionRecordStore()
  } catch {
    // Terminal routing remains usable when chat records cannot be installed.
  }
  const { runtime } = ctx
  const located = locateOrchestrationParty(
    params.address,
    {
      db: runtime.getOrchestrationDb(),
      records,
      terminalPaneKey: (handle) => runtime.getTerminalPaneKey(handle),
      terminalHandleForPaneKey: (paneKey) => runtime.getTerminalHandleForPaneKey(paneKey)
    },
    params.messageIds
  )
  // Omit owner-pairing peer fingerprints for teammate callers.
  if (!workspaceTeammateOf(ctx)) {
    return located
  }
  const { pairedServerFingerprint: _omit, ...rest } = located
  return rest.location?.kind === 'terminal'
    ? { ...rest, location: { ...rest.location, peerFingerprint: undefined } }
    : rest
}

/** The terminal worker a lookup answered with, or proved lost. */
function closedWorkerHandle(
  address: string,
  located: OrchestrationPartyLocationResult,
  db: OrchestrationDb
): string | null {
  if (located.location?.kind === 'terminal') {
    // Another server's terminal is that server's to reopen.
    return located.location.environmentId ? null : located.location.handle
  }
  if (located.lost !== 'terminal') {
    return null
  }
  return address.startsWith('dispatch:')
    ? (db.getDispatchContextById(address.slice('dispatch:'.length))?.assignee_handle ?? null)
    : address
}

async function showCaller({
  caller,
  orchestrationCaller,
  orchestrationCompatibilityEvidence,
  runtime
}: RpcContext): Promise<OrchestrationCallerShowResult> {
  const session = orchestrationCaller?.kind === 'peer' ? undefined : orchestrationCaller
  // The calling pane and launch secret prove a terminal agent even before its first hook.
  const terminal = !orchestrationCaller
    ? runtime.verifyOrchestrationCompatibilityCaller(orchestrationCompatibilityEvidence, {
        currentRuntimeLaunchSufficient: true
      })
    : null
  const result: OrchestrationCallerShowResult = {
    caller: session
      ? { orcaSessionId: formatOrcaSessionAddress(session.orcaSessionId), live: true }
      : null,
    terminal: terminal !== null
  }
  if (caller?.kind !== 'local-cli') {
    return result
  }

  let hostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID
  let workspaceId: string
  if (
    session &&
    (isStructuredWorkerHandle(session.terminalHandle) ||
      runtime.readBotWorkspacePlace(session.workspaceId) === 'home')
  ) {
    workspaceId = session.workspaceId
  } else if (terminal) {
    const authority = runtime.getOrchestrationDispatchAuthority(terminal.terminalHandle)
    const dispatch =
      authority &&
      runtime
        .getOrchestrationDb()
        ?.getActiveDispatchForTerminal(terminal.terminalHandle, authority.paneKey ?? undefined)
    if (
      !authority ||
      !dispatch ||
      authority.processIncarnation !== terminal.processIncarnation ||
      (dispatch.process_incarnation &&
        dispatch.process_incarnation !== authority.processIncarnation)
    ) {
      return result
    }
    workspaceId = authority.worktreeId
    if (authority.hostScope.kind === 'ssh') {
      hostId = toSshExecutionHostId(authority.hostScope.targetId)
    }
  } else {
    return result
  }

  const id = normalizeWorkspaceSessionKeyToWorkspaceId(workspaceId)
  const selector = parseWorkspaceKey(id)?.type === 'folder' ? id : `id:${id}`
  try {
    const workspace = await runtime.showManagedWorktree(selector, hostId, {
      requireUsableFolderPath: true
    })
    result.defaultCreationWorkspace = workspace.identity?.key
      ? `identity:${workspace.identity.key}`
      : selector
  } catch {
    result.defaultCreationWorkspace = null
  }
  return result
}

function sessionParty(sessionId: string, db: OrchestrationDb): OrchestrationSessionParty {
  if (!isOrcaSessionId(sessionId)) {
    throw new OrchestrationError(CODES.unknown, `${sessionId} is not an Orca session ID.`, {
      effectsApplied: false
    })
  }
  return resolveOrcaSessionParty(sessionId, db)
}

export const ORCHESTRATION_CALLER_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.callerShow',
    access: { kind: 'reads', targets: {} },
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    // Dispatch already admitted the environment's session; do not resolve another caller from params.
    handler: (_params, ctx): Promise<OrchestrationCallerShowResult> => showCaller(ctx)
  }),
  defineOrchestrationMethod({
    name: 'orchestration.sessionAddress',
    access: { kind: 'reads', targets: { sessionId: 'session' } },
    permission: 'workspace',
    share: 'not-shared',
    params: SessionAddressParams,
    // Only host records know the chat's /clear root.
    handler: (params, { runtime }): OrchestrationSessionAddressResult => {
      const party = sessionParty(params.sessionId, runtime.getOrchestrationDb())
      return { orcaSessionId: formatOrcaSessionAddress(party.orcaSessionId) }
    }
  }),
  defineOrchestrationMethod({
    name: 'orchestration.sessionActiveRuns',
    access: { kind: 'localOnly', targets: { sessionId: 'session' } },
    permission: 'workspace',
    share: 'not-shared',
    params: SessionAddressParams,
    handler: (params, { runtime }): OrchestrationSessionActiveRunsResult => {
      const db = runtime.getOrchestrationDb()
      const bound = db.runsBoundToCoordinator(sessionParty(params.sessionId, db))
      return {
        runIds: activeRunIds(
          db,
          bound.map((run) => run.id)
        ),
        cliCommand: localOrchestrationCliCommand()
      }
    }
  }),
  defineOrchestrationMethod({
    name: 'orchestration.partyLocation',
    // Answered from this Orca's records, as partyOpen is: a paired server's answer is in its own terms.
    access: { kind: 'localOnly', targets: { address: 'party', messageIds: 'message' } },
    permission: 'workspace',
    share: 'not-shared',
    params: PartyLocationParams,
    // Resolve the chat sender's live /clear successor on its owning host.
    handler: (params, ctx): Promise<OrchestrationPartyLocationResult> => locateParty(params, ctx)
  }),
  defineOrchestrationMethod({
    name: 'orchestration.partyOpen',
    access: { kind: 'localOnly', targets: { address: 'party', messageIds: 'message' } },
    permission: 'workspace',
    share: 'not-shared',
    params: PartyLocationParams,
    // The lookup, except that a terminal worker Orca closed resumes its conversation in a new terminal.
    handler: async (params, ctx): Promise<OrchestrationPartyLocationResult> => {
      const located = await locateParty(params, ctx)
      const db = ctx.runtime.getOrchestrationDb()
      const handle = db && closedWorkerHandle(params.address, located, db)
      const reopened = handle ? await openClosedWorkerTerminal(ctx.runtime, db, handle) : null
      return reopened ? { location: reopened } : located
    }
  })
]
