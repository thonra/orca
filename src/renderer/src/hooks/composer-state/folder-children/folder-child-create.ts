import { ensureWorktreeHasInitialTerminal } from '@/lib/workspace/activation/initial-surface/worktree-initial-terminal-seeding'
import { confirmWorkspaceSetupDecision } from '@/lib/workspace/creation/setup/workspace-setup-trust'
import { readIpcErrorDetail, readIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { useAppStore } from '@/store/index'
import { isRuntimeLineageParentMissingError } from '@/store/slices/worktrees/listing/runtime-worktree-rpc-errors'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { RuntimeConnectionChangedBeforeSendError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { FOLDER_CHILD_CREATE_REFUSED } from '../../../../../shared/folder-workspaces/folder-child-create'
import { WORKTREE_CREATE_EXACT_NAME_TAKEN_CODE } from '../../../../../shared/new-workspace/worktree-create-collision'
import { hasRuntimeRpcErrorCode } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import { translate } from '@/i18n/i18n'
import { readFolderChildStartupAgent } from '@/lib/workspace/creation/folder-child-startup-agent'
import type { FolderChildRequest, FolderChildResult } from './folder-child-draft'

import { reconcileFolderChild } from './folder-child-reconciliation'
import {
  parentIsAvailable,
  hasExactFolderParent,
  unattachedMessage,
  type CreatedFolderTarget
} from './folder-child-parent'

export async function createFolderChild(
  parent: CreatedFolderTarget,
  request: FolderChildRequest,
  isCancelled: () => boolean
): Promise<FolderChildResult> {
  const { repoId, executionHostId } = request.project
  const state = useAppStore.getState()
  if (!parentIsAvailable(parent) || executionHostId !== parent.executionHostId) {
    return {
      kind: 'failed',
      message: translate(
        'workspace.folderChildren.missingParent',
        'The selected Folder is no longer available.'
      )
    }
  }
  const [repo, duplicate] = state.repos.filter(
    (candidate) => candidate.id === repoId && getRepoExecutionHostId(candidate) === executionHostId
  )
  if (!repo || duplicate || repo.path !== request.projectPath || !isGitRepoKind(repo)) {
    return {
      kind: 'failed',
      message: translate(
        'workspace.folderChildren.missingProject',
        'The selected project is no longer available on this host.'
      )
    }
  }
  let sent = false
  try {
    const setup = await confirmWorkspaceSetupDecision(
      useAppStore.getState,
      repoId,
      request.setupDecision ?? 'inherit',
      executionHostId,
      isCancelled,
      undefined,
      { kind: 'base', baseBranch: request.baseBranch }
    )
    if (setup === 'cancelled' || isCancelled()) {
      return {
        kind: 'failed',
        message: translate('workspace.folderChildren.cancelled', 'Creation was cancelled.')
      }
    }
    const agent = await readFolderChildStartupAgent(repoId, executionHostId)
    if (isCancelled() || !parentIsAvailable(parent)) {
      return {
        kind: 'failed',
        message: isCancelled()
          ? translate('workspace.folderChildren.cancelled', 'Creation was cancelled.')
          : translate(
              'workspace.folderChildren.missingParent',
              'The selected Folder is no longer available.'
            )
      }
    }
    sent = true
    const result = await state.createWorktree(
      repoId,
      request.name,
      request.baseBranch,
      setup.setupDecision,
      undefined,
      'sidebar',
      request.name,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      request.requestId,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        executionHostId,
        folderChildStartupAgent: agent,
        expectedEnvironmentPairingRevision: parent.pairingRevision,
        branchIntent: 'create-exact',
        requiredFolderParent: {
          folderWorkspaceId: parent.folderWorkspaceId,
          projectGroupId: parent.projectGroupId,
          repoPath: request.projectPath,
          requestId: request.requestId
        },
        approvedSetupHash: setup.approvedSetupHash,
        approvedSetupHashes: setup.approvedSetupHashes
      }
    )
    const worktree = useAppStore
      .getState()
      .getKnownWorktreeById(result.worktree.id, executionHostId)
    if (
      !worktree ||
      worktree.repoId !== repoId ||
      worktree.folderChildRequestId !== request.requestId
    ) {
      return await reconcileFolderChild(parent, request)
    }
    const warnings = [result.warning]
    if (result.setupTrustMismatch) {
      warnings.push(
        translate(
          'workspace.folderChildren.setupTrust',
          'Setup was skipped because its contents changed.'
        )
      )
    }
    if (result.setupReceipt?.state === 'spawn_failed' && !result.warning) {
      warnings.push(translate('workspace.folderChildren.setupFailed', 'Setup could not start.'))
    }
    if (result.setup || result.defaultTabs?.tabs.length) {
      try {
        ensureWorktreeHasInitialTerminal(
          useAppStore.getState(),
          worktree.id,
          undefined,
          result.setup,
          undefined,
          result.defaultTabs,
          {
            executionHostId,
            backendStartupTerminalSpawned: result.startupTerminal?.spawned,
            activateCreatedTabs: false,
            callerProvidesSurface: Boolean(result.setup)
          }
        )
      } catch {
        warnings.push(translate('workspace.folderChildren.setupFailed', 'Setup could not start.'))
      }
    }
    const warning = warnings.filter(Boolean).join(' ') || undefined
    return hasExactFolderParent(
      worktree,
      parent.folderWorkspaceId,
      result.workspaceLineage ?? result.worktree.workspaceLineage
    )
      ? { kind: 'created', warning }
      : { kind: 'unattached', request, worktree, warning, message: unattachedMessage() }
  } catch (error) {
    const detail = readIpcErrorDetail(error)
    const needsSetupChoice =
      detail?.startsWith('Setup decision required for this repository') === true
    if (
      !sent ||
      error instanceof RuntimeConnectionChangedBeforeSendError ||
      needsSetupChoice ||
      hasRuntimeRpcErrorCode(error, FOLDER_CHILD_CREATE_REFUSED) ||
      hasRuntimeRpcErrorCode(error, WORKTREE_CREATE_EXACT_NAME_TAKEN_CODE) ||
      isRuntimeLineageParentMissingError(error)
    ) {
      return {
        kind: 'failed',
        message:
          readIpcErrorMessage(error) ??
          translate('workspace.folderChildren.failed', 'Worktree creation failed.'),
        needsSetupChoice
      }
    }
    return reconcileFolderChild(parent, request)
  }
}
