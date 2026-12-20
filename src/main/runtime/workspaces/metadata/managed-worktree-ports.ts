import type { MobileDiffReviewMutation } from '../../../../shared/file-review/diff-comment-types'
import type { GitPushTarget, WorkspaceBotOwner, Worktree } from '../../../../shared/worktree/types'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import type { ResolvedWorkspaceParent } from '../lineage/runtime-worktree-lineage-resolution'
import type { CrossStoreParentRef } from '../../../../shared/worktree/lineage-types'
import type { ResolvedWorktree } from '../catalog/runtime-worktree-path-identity'

export type Ports = {
  resolveWorktree: (selector: string) => Promise<ResolvedWorktree>
  /** The parent by its real kind; throws `selector_not_found` when absent. */
  resolveParent: (
    selector: string,
    options: { matchFolders: boolean }
  ) => Promise<ResolvedWorkspaceParent>
  validateParent: (worktree: ResolvedWorktree, parent: ResolvedWorktree) => void
  readStoreInstallationId?: () => Promise<string | undefined>
  invalidateResolved: () => void
  invalidateScan: (repoId: string) => void
  notifyChanged: (repoId: string) => void
  showWorktree: (selector: string) => Promise<Worktree>
}
export type Updates = Omit<Partial<WorktreeMeta>, 'pushTarget'> & {
  pushTarget?: GitPushTarget | null
  handedOverBotOwner?: WorkspaceBotOwner
  lineage?: {
    parentWorktree?: string
    /** path: and name: in parentWorktree may name a folder workspace. */
    matchFolderWorkspaces?: boolean
    crossStoreParent?: CrossStoreParentRef
    crossStoreParentIsBotHome?: true
    noParent?: boolean
    /** Write only while the current parent is this workspace key; else refuse, so a newer move stands. */
    ifParentWorkspace?: string | null
    ifWorktreeInstanceId?: string
  }
} & MobileDiffReviewMutation
