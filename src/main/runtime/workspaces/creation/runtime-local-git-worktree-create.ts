import { normalizeSparseDirectories } from '../../../ipc/repos/sparse-checkout-directories'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeManagedWorktreeCreateArgs } from './runtime-managed-worktree-create-types'
import type { RuntimeLocalWorktreeCreateBase } from './runtime-local-worktree-create-base'
import { isGeneratedWorktreeCreateName } from '../../../../shared/new-workspace/worktree-create-retry-policy'
import {
  addLocalWorktreeCheckout,
  type LocalWorktreeCheckout,
  type LocalWorktreeCheckoutArgs
} from '../../../workspaces/creation/worktree-create-checkout'
import { runtimePathExists } from '../catalog/runtime-worktree-filesystem'
import { hasLocalWorktreeBaseRef } from '../../../git/worktrees/creation/worktree-base-ref-probe'
import { assertRequiredFolderParent } from '../../../workspaces/creation/required-folder-parent'
import type { RuntimeLocalBaseRefRefresh } from './runtime-local-base-ref-refresh'

export type { RuntimeLocalBaseRefRefresh } from './runtime-local-base-ref-refresh'
export { startRuntimeLocalBaseRefRefresh } from './runtime-local-base-ref-refresh'

/** Settle the base refresh, then add the checkout from the base it left. */
export async function createRuntimeLocalGitWorktree(
  args: Pick<
    LocalWorktreeCheckoutArgs,
    | 'repo'
    | 'settings'
    | 'workspaceRoot'
    | 'branchName'
    | 'worktreePath'
    | 'checkoutExistingBranch'
    | 'gitOptions'
    | 'rearm'
    | 'timing'
  > & {
    request: RuntimeManagedWorktreeCreateArgs
    store: RuntimeStore
    base: RuntimeLocalWorktreeCreateBase
    effectiveSanitizedName?: string
    baseRefRefresh: RuntimeLocalBaseRefRefresh
    markCheckoutAttempted: () => void
  }
): Promise<LocalWorktreeCheckout & { sparseDirectories: string[]; staleBaseWarning?: string }> {
  const {
    request,
    base,
    effectiveSanitizedName,
    baseRefRefresh,
    store,
    markCheckoutAttempted,
    ...checkout
  } = args
  const staleBaseWarning = await baseRefRefresh.finish(args.checkoutExistingBranch, {
    skipRequiredBaseSettlement:
      request.branchIntent === 'open-existing-v2' && args.checkoutExistingBranch
  })
  const sparseDirectories = request.sparseCheckout
    ? normalizeSparseDirectories(request.sparseCheckout.directories)
    : []
  if (request.sparseCheckout && sparseDirectories.length === 0) {
    throw new Error('Sparse checkout requires at least one repo-relative directory.')
  }
  if (
    request.requiredFolderParent &&
    request.baseBranch &&
    !(await hasLocalWorktreeBaseRef(
      args.repo.path,
      base.remoteTrackingBase?.ref ?? base.baseBranch,
      args.gitOptions
    ))
  ) {
    throw new Error(`Base ref "${base.baseBranch}" was not found.`)
  }
  assertRequiredFolderParent(
    store,
    request.requiredFolderParent,
    request.lineage?.parentWorkspace,
    args.repo
  )
  markCheckoutAttempted()
  const added = await addLocalWorktreeCheckout({
    ...checkout,
    store,
    branchIntent: request.branchIntent,
    baseBranch: base.baseBranch,
    remoteTrackingBase: base.remoteTrackingBase,
    verifiedBase: base.verifiedBase,
    sparseDirectories,
    pushTarget: request.pushTarget,
    generatedNameToRetire:
      request.nameWasGenerated === true &&
      effectiveSanitizedName &&
      isGeneratedWorktreeCreateName(effectiveSanitizedName)
        ? effectiveSanitizedName
        : undefined,
    onCheckoutProgress: undefined,
    allowPreparedCheckout: true,
    pathExists: runtimePathExists
  })
  return { ...added, sparseDirectories, ...(staleBaseWarning ? { staleBaseWarning } : {}) }
}
