import type { TuiAgent } from '../../../../src/shared/agent-launch/catalog/tui-agent'
import {
  localAgentDetectionRead,
  remoteAgentDetectionRead
} from '../../new-workspace/creation/mobile-workspace-source-operations'
import { readWorkspaceAgentSettingsForCreate } from '../../new-workspace/creation/read-workspace-agent-settings'
import {
  pickWorkspaceAgent,
  type WorkspaceAgentSettings
} from '../../new-workspace/creation/workspace-agent-selection'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'

export async function readFolderChildStartupAgent(
  client: RpcClient,
  repoId: string,
  connectionId?: string | null
): Promise<TuiAgent | undefined> {
  const settings = await readWorkspaceAgentSettingsForCreate<WorkspaceAgentSettings>(client, {})
  if (
    settings.autoLaunchAgentOnWorkspaceCreate !== true ||
    !settings.defaultTuiAgent ||
    settings.defaultTuiAgent === 'blank'
  ) {
    return undefined
  }
  try {
    const detected = connectionId
      ? remoteAgentDetectionRead.interpret(
          await remoteAgentDetectionRead.request(client, { connectionId })
        )
      : localAgentDetectionRead.interpret(await localAgentDetectionRead.request(client, { repoId }))
    const agent = pickWorkspaceAgent(settings, detected.accepted ? new Set(detected.value) : null)
    return agent === 'blank' ? undefined : agent
  } catch {
    return undefined
  }
}
