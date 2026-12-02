import { agentLaunchPolicyRead } from '../../session/agent-launch/mobile-new-tab-settings-operations'
import { settingsRead } from '../../settings/mobile-settings-read-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { WorkspaceAgentSettings } from './workspace-agent-selection'

export async function readWorkspaceAgentSettingsForCreate<T extends WorkspaceAgentSettings>(
  client: RpcClient,
  fallback: T
): Promise<T> {
  // The general settings endpoint belongs to the relay desktop even on a scoped client.
  if (client.requestRoute?.(undefined).intermediary) {
    try {
      const { settings } = agentLaunchPolicyRead.interpret(
        await agentLaunchPolicyRead.request(client)
      )
      return {
        ...fallback,
        defaultTuiAgent: settings.defaultTuiAgent ?? null,
        disabledTuiAgents: settings.disabledTuiAgents ?? [],
        autoLaunchAgentOnWorkspaceCreate: settings.autoLaunchAgentOnWorkspaceCreate === true
      }
    } catch {
      return {
        ...fallback,
        defaultTuiAgent: null,
        disabledTuiAgents: [],
        autoLaunchAgentOnWorkspaceCreate: false
      }
    }
  }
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
