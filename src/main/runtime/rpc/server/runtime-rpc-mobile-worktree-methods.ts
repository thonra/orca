/** Workspace calls the phone makes on the workspace's host; spread into the execution-host routes. */
export const MOBILE_WORKTREE_RPC_METHODS = [
  'worktree.activate',
  'worktree.children',
  'worktree.create',
  'worktree.forceDeleteBranch',
  // Read-only: the Bots section lists the workspaces a bot's workers made from its home.
  'worktree.lineageList',
  'worktree.list',
  'worktree.listRetiredNames',
  'worktree.prefetchCreateBase',
  'worktree.ps',
  'worktree.resolveMrBase',
  'worktree.resolvePrBase',
  'worktree.rm',
  'worktree.runApprovedSetup',
  'worktree.set',
  'worktree.show',
  'worktree.sleep'
] as const
