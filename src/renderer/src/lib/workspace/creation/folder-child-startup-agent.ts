import { loadProjectLaunchContext } from '@/lib/agent-session/launch/inventory/agent-detection-target-inventory'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { readWorkspaceCreationAgentSettings } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { useAppStore } from '@/store/index'
import { pickQuickWorkspaceAgent } from '../../../../../shared/agent-launch/catalog/quick-workspace-agent-selection'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

export async function readFolderChildStartupAgent(
  repoId: string,
  executionHostId: ExecutionHostId
): Promise<TuiAgent | undefined> {
  const target = ipcOrRuntimeTargetForHostId(executionHostId)
  if (!target) {
    return undefined
  }
  // These background creates provision a terminal on the checkout's host.
  const settings = await readWorkspaceCreationAgentSettings(useAppStore.getState(), {
    kind: 'git-worktree',
    repoId,
    executionHostId
  })
  if (
    settings?.autoLaunchAgentOnWorkspaceCreate !== true ||
    !settings.defaultTuiAgent ||
    settings.defaultTuiAgent === 'blank'
  ) {
    return undefined
  }
  const context = await loadProjectLaunchContext(target, repoId).catch(() => undefined)
  return (
    pickQuickWorkspaceAgent(settings, context?.agents ?? null, settings.disabledTuiAgents) ??
    undefined
  )
}
