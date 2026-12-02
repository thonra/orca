import { useEffect, useState } from 'react'
import { readWorkspaceAgentSettingsForCreate } from '../../new-workspace/creation/read-workspace-agent-settings'
import type { WorkspaceAgentSettings } from '../../new-workspace/creation/workspace-agent-selection'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { scopeRpcClientToExecutionHost } from '../../worktree/execution-hosts/execution-host-scoped-rpc-client'
import type { RepoSummary } from '../mobile-tasks-provider-detail-types'
import { taskRepoServer } from '../repositories/task-repo-host-routing'

export function useTaskWorkspaceAgentSettings(
  client: RpcClient | null,
  repo: RepoSummary | null,
  desktopSettings: WorkspaceAgentSettings
): WorkspaceAgentSettings {
  const server = taskRepoServer(repo ?? undefined)
  const serverClient = client && server ? scopeRpcClientToExecutionHost(client, server) : null
  const [policy, setPolicy] = useState<{
    client: RpcClient
    settings: WorkspaceAgentSettings
  } | null>(null)

  useEffect(() => {
    if (!serverClient) {
      return
    }
    let stale = false
    void readWorkspaceAgentSettingsForCreate<WorkspaceAgentSettings>(serverClient, {}).then(
      (settings) => {
        if (!stale) {
          setPolicy({ client: serverClient, settings })
        }
      }
    )
    return () => {
      stale = true
    }
  }, [serverClient])

  if (!server) {
    return desktopSettings
  }
  return policy?.client === serverClient ? policy.settings : {}
}
