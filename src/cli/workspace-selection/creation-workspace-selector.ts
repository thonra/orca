import {
  readInjectedAgentSessionId,
  readInjectedBotToken
} from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { isStructuredWorkerHandle } from '../../shared/orchestration/workers/structured-worker-handle'
import type { OrchestrationCallerShowResult } from '../../shared/orchestration/orchestration-caller-status'
import { getOptionalStringFlag } from '../arguments/flags'
import type { RuntimeClient } from '../runtime/client'
import { isLaunchedByAnotherRuntime } from '../runtime/connection/runtime-source-fence'
import { RuntimeClientError } from '../runtime/connection/types'
import { getBrowserWorktreeSelector } from './workspace-selector'

export type CreationWorkspaceSelection = {
  worktree?: string
  preflightRuntimeId?: string
}

/** Only creation defaults to the authenticated Bot Home or Worker binding before inferring cwd. */
export async function getCreationWorkspaceSelection(
  flags: Map<string, string | boolean>,
  cwd: string,
  client: RuntimeClient
): Promise<CreationWorkspaceSelection> {
  const explicit = getOptionalStringFlag(flags, 'worktree')
  if (!client.isRemote && (!explicit || explicit === 'all')) {
    const handle = process.env.ORCA_TERMINAL_HANDLE
    const needsBinding = Boolean(readInjectedBotToken() || isStructuredWorkerHandle(handle))
    if (
      !isLaunchedByAnotherRuntime(process.env, client.userDataPath) &&
      (readInjectedAgentSessionId() || (handle && process.env.ORCA_AGENT_LAUNCH_TOKEN))
    ) {
      const response = await client
        .call<OrchestrationCallerShowResult>('orchestration.callerShow')
        .catch(() => undefined)
      const worktree = response?.result.defaultCreationWorkspace
      if (response && worktree && !explicit) {
        return { worktree, preflightRuntimeId: response._meta.runtimeId }
      }
      if (worktree !== undefined) {
        throw missingCreationWorkspace()
      }
    }
    if (needsBinding) {
      throw missingCreationWorkspace()
    }
  }
  return { worktree: await getBrowserWorktreeSelector(flags, cwd, client) }
}

function missingCreationWorkspace(): RuntimeClientError {
  return new RuntimeClientError(
    'invalid_argument',
    'Could not select a workspace from the calling Bot or Worker. Pass --worktree <selector> to name an available workspace. Nothing was created.'
  )
}
