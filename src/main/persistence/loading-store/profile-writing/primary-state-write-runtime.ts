import type { DurableProfileStateMutation, StoreRuntimeState } from '../store-runtime-state'
import { suspendGithubCachePersistence } from '../github-cache/github-cache-persistence'

export type PrimaryStateWriteOperationsRuntime = Pick<
  StoreRuntimeState,
  | 'activeViewPreference'
  | 'dataFile'
  | 'dirtyProfileStateDomains'
  | 'durableMutationPhase'
  | 'fatalMutationError'
  | 'flushOrThrow'
  | 'runDurableMutation'
  | 'firstPendingSaveAt'
  | 'githubCachePersistTimer'
  | 'githubCacheRows'
  | 'lastDurableWriteGeneration'
  | 'lastWrittenStateHash'
  | 'pendingSnapshotFileWork'
  | 'automationRunsChanges'
  | 'pendingWrite'
  | 'profileMaintenancePending'
  | 'profileStateAuthority'
  | 'protectedSecrets'
  | 'quitFlushStarted'
  | 'state'
  | 'writeGeneration'
  | 'writeTimer'
  | 'writesFrozen'
  | 'workspaceSessionWriteListeners'
  | 'workspaceSessionOperationListeners'
  | 'layoutEditorViews'
>

export function markPrimaryStateWriteDurable(
  runtime: Pick<StoreRuntimeState, 'lastDurableWriteGeneration'>,
  generation: number
): void {
  runtime.lastDurableWriteGeneration = Math.max(runtime.lastDurableWriteGeneration, generation)
}

export async function verifyCurrentProfileRevision(
  runtime: PrimaryStateWriteOperationsRuntime
): Promise<void> {
  const authority = runtime.profileStateAuthority
  if (!authority?.assertCurrentRevision) {
    throw new Error('Profile state revision verification is unavailable')
  }
  await authority.assertCurrentRevision()
}

export async function verifyFailedProfileWrite(
  runtime: PrimaryStateWriteOperationsRuntime,
  mutation: DurableProfileStateMutation<unknown>
): Promise<boolean> {
  if (!mutation.rollbackIfRevisionUnchanged) {
    return false
  }
  try {
    const authority = runtime.profileStateAuthority
    if (!authority?.asynchronous) {
      throw new Error('The profile writer cannot verify the failed mutation')
    }
    await authority.assertCurrentRevision()
    return true
  } catch (verificationError) {
    // A later profile save must not serialize a mutation whose commit status is still unknown.
    await stopAfterFailedPrimaryStateMutation(runtime, verificationError).catch((closeError) => {
      console.error('[persistence] Could not close unverified profile persistence:', closeError)
    })
    return false
  }
}

export function canReuseDurableProfileState(
  runtime: Pick<StoreRuntimeState, 'lastWrittenStateHash' | 'profileStateAuthority'>,
  stateHash: string
): boolean {
  if (stateHash !== runtime.lastWrittenStateHash) {
    return false
  }
  const authority = runtime.profileStateAuthority
  if (authority?.asynchronous) {
    throw new Error('Live profile persistence requires an awaited revision check')
  }
  if (authority && !authority.assertCurrentRevision) {
    return false
  }
  authority?.assertCurrentRevision?.()
  return true
}

export async function stopAfterFailedPrimaryStateMutation(
  runtime: PrimaryStateWriteOperationsRuntime,
  error: unknown
): Promise<void> {
  // Throwing callbacks supply no rollback; freeze persistence rather than commit partial edits.
  runtime.writesFrozen = true
  runtime.quitFlushStarted = true
  runtime.fatalMutationError = error instanceof Error ? error : new Error(String(error))
  if (runtime.writeTimer) {
    clearTimeout(runtime.writeTimer)
    runtime.writeTimer = null
  }
  suspendGithubCachePersistence(runtime)
  await runtime.profileStateAuthority?.close?.()
}
