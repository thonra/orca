import { hostUnavailableFailure } from './workspace-browser-tab-presentation'
import type { OpenWorkspaceBrowserTabRequest } from './workspace-browser-tab-request'
import { selectBotsEnabled } from '@/lib/bots-enabled'
import { translate } from '@/i18n/i18n'
import { readBotGroups } from '@/lib/bot-group-catalog-snapshot'
import { resolveWorktreeOperationRouteForHost } from '@/lib/workspace/ownership/worktree-operation-route'
import { getRuntimeClientCreationActionPolicy } from '@/lib/workspace/creation/surface-policy/client-creation-action-policy'
import type { AppState } from '@/store/types'
import type { RuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { blocksFolderWorkspaceActivation } from '../../../../../shared/folder-workspaces/folder-workspace-path-status'

export function findBotGroupBrowserHome(
  worktreeId: string,
  hostId: ExecutionHostId | null | undefined
): BotGroup | undefined {
  return hostId && worktreeId.startsWith('folder:')
    ? readBotGroups().find(
        (group) =>
          group.hostId === hostId && folderWorkspaceKey(group.folderWorkspaceId) === worktreeId
      )
    : undefined
}

export function getBotGroupBrowserHome(state: AppState, group: BotGroup) {
  const home = state.getKnownWorktreeById(folderWorkspaceKey(group.folderWorkspaceId), group.hostId)
  return home?.hostId === group.hostId && !home.isArchived ? home : undefined
}

export type BotGroupBrowserOwner = {
  groupId: string
  hostId: ExecutionHostId
  instanceId: string | undefined
}

export function resolveBotGroupBrowserRoute(
  state: AppState,
  worktreeId: string,
  owner: BotGroupBrowserOwner,
  statuses?: RuntimeStatuses
) {
  const group = findBotGroupBrowserHome(worktreeId, owner.hostId)
  const home =
    group && group.id === owner.groupId ? getBotGroupBrowserHome(state, group) : undefined
  const route =
    home && home.instanceId === owner.instanceId
      ? resolveWorktreeOperationRouteForHost(state, worktreeId, owner.hostId)
      : null
  if (
    !group ||
    route?.executionHostId !== owner.hostId ||
    blocksFolderWorkspaceActivation(
      state.getFreshFolderWorkspacePathStatus(
        { scope: 'folder-workspace', folderWorkspaceId: group.folderWorkspaceId },
        { runtimeEnvironmentId: route.runtimeEnvironmentId }
      )
    )
  ) {
    return null
  }
  const availability = getRuntimeClientCreationActionPolicy(
    state,
    route.runtimeEnvironmentId,
    false,
    statuses
  )['managed-browser']
  // A paired group cannot use Electron's generic fallback to this desktop's browser.
  if (
    availability.state !== 'enabled' ||
    (route.runtimeEnvironmentId && availability.provider !== 'paired-runtime')
  ) {
    return null
  }
  return route
}

export function botGroupBrowserUnavailableMessage(): string {
  return translate(
    'bots.groups.browserUnavailable',
    'Browser pages are unavailable on this group’s host.'
  )
}

export function assertBotGroupRoute(state: AppState, request: OpenWorkspaceBrowserTabRequest) {
  const route = request.botGroupOwner
    ? resolveBotGroupBrowserRoute(state, request.workspaceId, request.botGroupOwner)
    : null
  if (!route) {
    throw hostUnavailableFailure(
      botGroupBrowserUnavailableMessage(),
      'group browser route unavailable'
    )
  }
  return route
}

export function qualifyBotGroupBrowserRequest(
  state: AppState,
  request: OpenWorkspaceBrowserTabRequest,
  capturedHost: ExecutionHostId | null | undefined
): OpenWorkspaceBrowserTabRequest {
  if (
    request.botGroupOwner ||
    !selectBotsEnabled(state) ||
    !request.workspaceId.startsWith('folder:')
  ) {
    return request
  }
  const hostId =
    capturedHost ??
    (state.activeWorktreeId === request.workspaceId
      ? (state.activeWorkspaceExecutionHostId ??
        state.getKnownWorktreeById(request.workspaceId)?.hostId)
      : null)
  const group = findBotGroupBrowserHome(request.workspaceId, hostId)
  if (!group) {
    const sourceTabId = request.linkContext?.linkIntent?.sourceTabId
    if (sourceTabId && state.getTab(sourceTabId)?.contentType === 'room') {
      throw hostUnavailableFailure(botGroupBrowserUnavailableMessage(), 'group home unavailable')
    }
    return request
  }
  const home = getBotGroupBrowserHome(state, group)
  if (!home) {
    throw hostUnavailableFailure(botGroupBrowserUnavailableMessage(), 'group home unavailable')
  }
  return {
    ...request,
    botGroupOwner: { groupId: group.id, hostId: group.hostId, instanceId: home.instanceId }
  }
}
