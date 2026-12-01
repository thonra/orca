import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { FolderChildCreateRefusedError } from '../../../../../../shared/folder-workspaces/folder-child-create'
import {
  isRecoverableRemoteRuntimeConnectionError,
  toRemoteRuntimeClientErrorLike
} from '../../../../../../shared/remote-runtime/remote-runtime-client-error-classification'
import {
  WORKTREE_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY,
  WORKTREE_CREATE_REQUIRED_FOLDER_PARENT_CAPABILITY
} from '../../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import type { CreateWorktreeResult } from '../../../../../../shared/worktree/create-types'

export async function createFolderChildOnRuntimeHost(
  environmentId: string,
  params: Record<string, unknown>,
  pairingRevision: number | undefined
): Promise<CreateWorktreeResult> {
  const target = { kind: 'environment' as const, environmentId }
  const expectedEnvironmentPairingRevision = captureRuntimeEnvironmentRequestRevision(
    environmentId,
    pairingRevision
  )
  const replay: { runtimeId?: string; deadline?: number } = {}
  try {
    return await callRuntimeRpc<CreateWorktreeResult>(target, 'worktree.create', params, {
      timeoutMs: 10 * 60_000,
      wake: true,
      expectedEnvironmentPairingRevision,
      paramsForStatus: (status) => {
        if (!status?.capabilities?.includes(WORKTREE_CREATE_REQUIRED_FOLDER_PARENT_CAPABILITY)) {
          throw new FolderChildCreateRefusedError(
            translate(
              'workspace.folderChildren.updateHost',
              'Update Orca on the Folder’s host to create child worktrees.'
            )
          )
        }
        const ttl = status.worktreeCreateIdempotency?.dedupeTtlMs
        if (
          status.capabilities.includes(WORKTREE_CREATE_IDEMPOTENCY_RUNTIME_CAPABILITY) &&
          typeof ttl === 'number' &&
          Number.isFinite(ttl) &&
          ttl > 0
        ) {
          replay.runtimeId = status.runtimeId
          replay.deadline = Date.now() + ttl
        }
        return params
      }
    })
  } catch (error) {
    if (
      !replay.runtimeId ||
      replay.deadline === undefined ||
      Date.now() >= replay.deadline ||
      !isRecoverableRemoteRuntimeConnectionError(toRemoteRuntimeClientErrorLike(error))
    ) {
      throw error
    }
    const deadline = replay.deadline
    try {
      // This runtime keeps both outcomes under the original key until the advertised deadline.
      return await callRuntimeRpc<CreateWorktreeResult>(target, 'worktree.create', params, {
        timeoutMs: 10 * 60_000,
        wake: true,
        expectedEnvironmentPairingRevision,
        expectedEnvironmentRuntimeId: replay.runtimeId,
        beforeSend: () => {
          if (Date.now() >= deadline) {
            throw error
          }
        }
      })
    } catch {
      // A replay refusal alone cannot establish what the first request did.
      throw error
    }
  }
}
