import { settingsRead } from '../../settings/mobile-settings-read-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { WorkspaceAgentSettings } from './workspace-agent-selection'

export async function readWorkspaceAgentSettingsForCreate<T extends WorkspaceAgentSettings>(
  client: RpcClient,
  fallback: T
): Promise<T> {
  try {
    const result = settingsRead.interpret(await settingsRead.request(client))
    if (result.accepted && result.value != null) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Callers share the host settings projection.
      return result.value as T
    }
  } catch {
    // A failed read cannot confirm an automatic launch.
  }
  return { ...fallback, autoLaunchAgentOnWorkspaceCreate: false }
}
