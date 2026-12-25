import type { CodexAppServerConnection } from './codex-app-server-connection-types'
import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import {
  CODEX_PROJECT_GROUP_SCOPE_MINIMUM_VERSION,
  parseCodexCliVersion
} from '../../../shared/agent-launch/startup/codex-cli-installation'

const initializeResponses = new WeakMap<CodexAppServerConnection, unknown>()

export function codexAppServerInitializeResponse(connection: CodexAppServerConnection): unknown {
  return initializeResponses.get(connection)
}

/** The caller owns the bound; null leaves cancellation to its startup signal. */
export async function initializeCodexAppServerConnection(
  connection: CodexAppServerConnection,
  timeoutMs: number | null
): Promise<unknown> {
  const result = await connection.request(
    'initialize',
    {
      clientInfo: { name: 'orca_desktop', title: 'Orca', version: '0.0.0' },
      capabilities: {
        experimentalApi: true,
        requestAttestation: false,
        mcpServerOpenaiFormElicitation: false,
        // Lets a user thread in Full Access show an MCP server's form instead of Codex declining it.
        extensions: { 'openai/standard-form-input': {} }
      }
    },
    { timeoutMs }
  )
  initializeResponses.set(connection, result)
  connection.notify('initialized')
  return result
}

export function codexSupportsApplicationContext(initialize: unknown): boolean {
  if (
    typeof initialize !== 'object' ||
    initialize === null ||
    !('userAgent' in initialize) ||
    typeof initialize.userAgent !== 'string'
  ) {
    return false
  }
  const version = parseCodexCliVersion(/^\S+\/([^\s/]+)/.exec(initialize.userAgent)?.[1])
  return (
    version !== null && compareAppVersions(version, CODEX_PROJECT_GROUP_SCOPE_MINIMUM_VERSION) >= 0
  )
}

/** Fires `onInitialized` on `initialized`; returns true when a kept server skips re-sending it. */
export function observeCodexInitialized(
  method: string,
  keptInitialize: unknown,
  onInitialized?: () => void
): boolean {
  if (method !== 'initialized') {
    return false
  }
  onInitialized?.()
  return keptInitialize !== null
}
