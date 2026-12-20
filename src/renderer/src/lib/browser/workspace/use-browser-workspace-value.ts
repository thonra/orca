import { useCallback } from 'react'
import { useAppStateView, useAppViewExternalStore } from '@/store/retained-views/app-state-view'
import { appRuntimeStatusSubscriptions } from '@/store/slices/runtime-status/views/runtime-status-owner'
import type { AppState } from '@/store/types'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'

const home = [
  'worktreesByRepo',
  'folderWorkspaces',
  'detectedWorktreesByRepo',
  'floatingWorkspacePath',
  'repos',
  'projectGroups'
] as const
const subscribeWorkspace = {
  home: (notify: () => void) => subscribeAppStoreKeys(home, notify),
  route: (notify: () => void) =>
    subscribeAppStoreKeys(
      [
        ...home,
        'folderWorkspacePathStatuses',
        'settings',
        'runtimeEnvironments',
        'removedRuntimeEnvironmentIds',
        'activeWorktreeId',
        'activeWorkspaceExecutionHostId',
        'orcaProfileAuthStatus'
      ],
      notify
    ),
  tree: (notify: () => void) =>
    subscribeAppStoreKeys(
      [
        ...home,
        'settings',
        'orcaProfileAuthStatus',
        'activeWorktreeId',
        'activeWorkspaceExecutionHostId',
        'worktreeLineageById',
        'workspaceLineageByChildKey',
        'ownLineageInstallationId',
        'crossStoreLineageByStoreKey',
        'removedRuntimeEnvironmentIds',
        'browserTabsByWorktree',
        'browserPagesByWorkspace',
        'unifiedTabsByWorktree',
        'activeBrowserTabId',
        'activeTabType'
      ],
      notify
    ),
  rename: (notify: () => void) =>
    subscribeAppStoreKeys(
      [
        ...home,
        'tabsByWorktree',
        'unifiedTabsByWorktree',
        'terminalLayoutsByTabId',
        'settings',
        'agentStatusByPaneKey',
        'sleepingAgentSessionsByPaneKey',
        'paneForegroundAgentByPaneKey'
      ],
      notify
    )
}

// The tree and group routes also follow the separate host status owner.
export function useBrowserWorkspaceValue<T>(
  scope: keyof typeof subscribeWorkspace,
  read: (state: AppState) => T
): T {
  const view = useAppStateView()
  const subscribe = useCallback(
    (notify: () => void) => {
      const stop = subscribeWorkspace[scope](notify)
      if (scope !== 'tree' && scope !== 'route') {
        return stop
      }
      const stopHosts = appRuntimeStatusSubscriptions().subscribeStatuses(notify)
      return () => {
        stop()
        stopHosts()
      }
    },
    [scope]
  )
  return useAppViewExternalStore(subscribe, () => read(view.getState()))
}
