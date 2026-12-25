import { createBrowserLinkHostMatcher } from '../navigation/browser-link-owner'
import {
  isExpectedRuntimeBrowserRoute,
  isSshDeploymentClientBrowserRoute,
  isExpectedSshBrowserRoute
} from './workspace-browser-route-eligibility'
import {
  workspaceBrowserLinkDestination,
  createClientBrowserTab,
  prepareRuntimeBrowserLink,
  browserTabMaterializedCallback,
  resolveRuntimeBrowserLinkProfileId
} from './workspace-browser-link-open'
import { createWebRuntimeSessionBrowserTab } from '@/runtime/browser/creation/web-runtime-browser-creation'
import type { WebRuntimeBrowserCreationFailureInfo } from '@/runtime/browser/creation/web-runtime-browser-creation-context'
import { resolveWebRuntimeBrowserClientTargetGroup } from '@/runtime/browser/creation/web-runtime-browser-client-target-group'
import { useAppStore } from '@/store/index'
import { resolveNewBrowserTabProfile } from '@/store/slices/browser/profiles/browser-new-tab-profile'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  getClientCreationActionPolicy,
  getRuntimeClientCreationActionPolicy
} from '../../workspace/creation/surface-policy/client-creation-action-policy'
import type { ClientCreationActionAvailability } from '../../workspace/creation/surface-policy/client-creation-action-policy'
import { resolveWorktreeOperationRoute } from '../../workspace/ownership/worktree-operation-route'
import { getFixedWorkspaceOperationRoute } from '../../workspace/ownership/fixed-workspace-operation-route'
import {
  hostUnavailableFailure,
  intentPresentation,
  NOT_WEB_LINK,
  openFailure,
  remoteOpenFailure,
  routeFailure,
  validateTarget,
  WorkspaceBrowserOpenError
} from './workspace-browser-tab-presentation'
import type {
  BrowserLinkOpenContext,
  BrowserOpenOutcome
} from '../navigation/browser-link-destination'
import { qualifyBotGroupBrowserRequest, assertBotGroupRoute } from './bot-group-browser-owner'

import type { OpenWorkspaceBrowserTabRequest } from './workspace-browser-tab-request'

export type { OpenWorkspaceBrowserTabRequest } from './workspace-browser-tab-request'

function assertManagedBrowserEnabled(
  availability: ClientCreationActionAvailability,
  presentation: { error: string }
): asserts availability is Extract<ClientCreationActionAvailability, { state: 'enabled' }> {
  if (availability.state !== 'enabled') {
    throw routeFailure(presentation.error, availability.reason, 'browser_unavailable')
  }
}

/** Resolves to the page id when the page renders on this desktop, else null. */
export async function openWorkspaceBrowserTab(
  request: OpenWorkspaceBrowserTabRequest
): Promise<string | null> {
  if (request.linkContext?.isCurrentRequest?.() === false) {
    request.onLinkOutcome?.({ status: 'superseded' })
    return null
  }
  const presentation = intentPresentation(request.intent, request.url)
  if (
    !(request.intent.kind === 'new-tab' && request.url === 'about:blank') &&
    !validateTarget(request.url)
  ) {
    throw openFailure(presentation.error, 'target is not an http(s) URL', undefined, NOT_WEB_LINK)
  }
  const state = useAppStore.getState()
  const capturedHost = request.linkContext?.linkIntent?.hostId
  request = qualifyBotGroupBrowserRequest(state, request, capturedHost)
  const groupRoute = request.botGroupOwner ? assertBotGroupRoute(state, request) : null
  const availability = (
    groupRoute
      ? getRuntimeClientCreationActionPolicy(state, groupRoute.runtimeEnvironmentId, false)
      : getClientCreationActionPolicy(state, request.workspaceId)
  )['managed-browser']
  assertManagedBrowserEnabled(availability, presentation)
  const route =
    groupRoute ??
    getFixedWorkspaceOperationRoute(request.workspaceId, state) ??
    resolveWorktreeOperationRoute(state, request.workspaceId)
  if (!route) {
    throw hostUnavailableFailure(presentation.error, 'no active worktree route')
  }
  if (
    capturedHost &&
    (!route.executionHostId ||
      !createBrowserLinkHostMatcher(
        state,
        request.workspaceId,
        route.executionHostId
      )(capturedHost))
  ) {
    request.onLinkOutcome?.({ status: 'refused' })
    return null
  }
  const environmentId = route.runtimeEnvironmentId?.trim() || null
  const expectedEnvironmentId = request.expectedRuntimeEnvironmentId?.trim() ?? null
  const expectedSshConnectionId = request.expectedSshConnectionId?.trim() ?? null
  if (expectedEnvironmentId !== null && expectedSshConnectionId !== null) {
    throw routeFailure(
      presentation.error,
      'browser owner assertion is ambiguous',
      'owner_ambiguous'
    )
  }
  const runtimeOwnerRoute =
    expectedEnvironmentId !== null &&
    isExpectedRuntimeBrowserRoute(
      state,
      availability,
      route,
      request.workspaceId,
      expectedEnvironmentId,
      request.allowClientBrowserFallback
    )
  const sshDeploymentClientRoute =
    expectedEnvironmentId !== null &&
    !runtimeOwnerRoute &&
    isSshDeploymentClientBrowserRoute(
      state,
      availability,
      route,
      request.workspaceId,
      expectedEnvironmentId,
      request.allowSshDeviceBrowser
    )
  if (expectedEnvironmentId !== null && !runtimeOwnerRoute && !sshDeploymentClientRoute) {
    throw routeFailure(
      presentation.error,
      'asserted runtime cannot provide this managed browser',
      'browser_unavailable'
    )
  }
  if (
    expectedSshConnectionId !== null &&
    !isExpectedSshBrowserRoute(
      state,
      availability,
      route,
      request.workspaceId,
      expectedSshConnectionId,
      request.allowClientBrowserFallback || request.allowSshDeviceBrowser
    )
  ) {
    throw routeFailure(
      presentation.error,
      'asserted SSH connection cannot provide this browser',
      'ssh_browser_unavailable'
    )
  }
  const host = parseExecutionHostId(route.executionHostId)
  if (!environmentId) {
    if (!host || host.kind === 'runtime') {
      throw hostUnavailableFailure(presentation.error, 'workspace host is unresolved')
    }
    return createClientBrowserTab(state, request, host.id, presentation)
  }
  if (
    route.executionHostId &&
    (!host || (host.kind === 'runtime' && host.environmentId !== environmentId))
  ) {
    throw hostUnavailableFailure(presentation.error, 'workspace host does not own its runtime')
  }
  // Preserve desktop-provider behavior only for opted-in sources and SSH-deployed servers.
  if (
    (request.browseFromThisDevice && expectedEnvironmentId === null && host?.kind === 'runtime') ||
    ((expectedEnvironmentId === null ||
      sshDeploymentClientRoute ||
      (request.allowClientBrowserFallback && runtimeOwnerRoute)) &&
      availability.provider === 'local-client')
  ) {
    const localHostId = host && host.kind !== 'runtime' ? host.id : LOCAL_EXECUTION_HOST_ID
    const ownerHostId =
      host?.kind === 'runtime' && route.executionHostId ? route.executionHostId : localHostId
    return createClientBrowserTab(state, request, localHostId, presentation, ownerHostId)
  }
  const destination =
    request.linkContext && route.executionHostId
      ? workspaceBrowserLinkDestination(
          request,
          route.executionHostId,
          environmentId,
          route.executionHostId
        )
      : null
  const placement = destination
    ? prepareRuntimeBrowserLink(request, destination)
    : { status: 'create' as const, groupId: request.targetGroupId }
  if (placement.status !== 'create') {
    request.onLinkOutcome?.(placement)
    return placement.status === 'opened' ? placement.result.browserPageId : null
  }
  const targetGroupId = placement.groupId
  let created = false
  let failure: WebRuntimeBrowserCreationFailureInfo | null = null
  try {
    created = await createWebRuntimeSessionBrowserTab({
      worktreeId: request.workspaceId,
      environmentId,
      url: request.url,
      ...resolveWebRuntimeBrowserClientTargetGroup(
        state,
        { ...request, targetGroupId, ...(destination ? { split: placement.split } : {}) },
        environmentId
      ),
      ...(destination
        ? { profileId: resolveRuntimeBrowserLinkProfileId(state, request.workspaceId, destination) }
        : request.botGroupOwner
          ? {
              profileId: resolveNewBrowserTabProfile(
                state,
                request.workspaceId,
                request.botGroupOwner.hostId
              ).sessionProfileId
            }
          : {}),
      ...(request.linkContext ? { isCurrentRequest: request.linkContext.isCurrentRequest } : {}),
      ...(request.botGroupOwner
        ? { validateOwner: () => assertBotGroupRoute(useAppStore.getState(), request) }
        : {}),
      onMaterialized: browserTabMaterializedCallback(request, destination),
      ...(request.afterTabId ? { clientAfterTabId: request.afterTabId } : {}),
      // Owner-pinned links need the host tab published before client reconciliation.
      ...(expectedEnvironmentId !== null ? { waitForRegistration: true } : {}),
      placementPreference: request.placementPreference,
      // Tab-bar opens must surface their workspace or background creates appear to do nothing.
      ...(request.focusOnCreate !== undefined ? { focusOnCreate: request.focusOnCreate } : {}),
      selectWorktree: request.selectWorktree !== false,
      stagedTitle: presentation.title,
      stagedFocusAddressBar: request.intent.kind === 'new-tab',
      failureLogMode: 'operation-only',
      onFailure: (info) => (failure = info)
    })
  } catch (error) {
    throw remoteOpenFailure(presentation.error, failure, error)
  }
  if (!created) {
    throw remoteOpenFailure(presentation.error, failure, null)
  }
  return null
}

/** Detailed link results are additive to the generic page-id contract. */
export async function openWorkspaceBrowserTabForLink(
  request: OpenWorkspaceBrowserTabRequest & { linkContext: BrowserLinkOpenContext }
): Promise<BrowserOpenOutcome> {
  let outcome: BrowserOpenOutcome = { status: 'failed' }
  try {
    await openWorkspaceBrowserTab({
      ...request,
      onLinkOutcome: (result) => {
        outcome = result
      }
    })
  } catch (error) {
    if (request.linkContext.isCurrentRequest?.() === false) {
      return { status: 'superseded' }
    }
    // A failure that knows its reason keeps it, so the toast can name it.
    if (error instanceof WorkspaceBrowserOpenError) {
      throw error
    }
    return { status: 'failed' }
  }
  return outcome
}
