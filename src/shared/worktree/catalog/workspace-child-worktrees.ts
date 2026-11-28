import type { ExecutionHostId } from '../../execution-host/execution-host'

export type WorkspaceChildWorktree = {
  name: string
  project: string
  executionHostId: ExecutionHostId
  path: string
  selector: string
}

export type WorkspaceChildWorktreeList = {
  coverage: 'current-store'
  status: 'complete' | 'partial' | 'unavailable'
  worktrees: WorkspaceChildWorktree[]
}
