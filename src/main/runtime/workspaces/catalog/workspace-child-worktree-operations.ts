import type { WorkspaceChildWorktreeList } from '../../../../shared/worktree/catalog/workspace-child-worktrees'
import type { AgentSessionExecutionLocation } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  folderIdOfSelector,
  normalizeWorkspaceSessionKeyToWorkspaceId
} from '../../../../shared/workspace/identity/workspace-scope'
import { snapshotPendingWorktreeRemovals } from '../../../workspaces/removal/worktree-removal-listing'
import {
  projectWorkspaceChildWorktrees,
  unavailableWorkspaceChildWorktrees,
  workspaceChildWorktreeRepos
} from './runtime-workspace-child-worktrees'
import { RuntimeStructuredChatServices } from '../../agent-session/installation/runtime-structured-chat-services'
import type { RuntimeWorkspaceSelectors } from '../workspace-selectors'
import type { ResolvedWorktreeSnapshot } from './runtime-resolved-worktree-cache'
import type { RuntimeWorkspaceCatalog } from './workspace-catalog'

export abstract class RuntimeWorkspaceChildWorktrees extends RuntimeStructuredChatServices {
  protected abstract computeResolvedWorktrees(
    ...args: Parameters<RuntimeWorkspaceCatalog['computeResolvedWorktrees']>
  ): ReturnType<RuntimeWorkspaceCatalog['computeResolvedWorktrees']>

  protected abstract matchWorktreeSelector(
    ...args: Parameters<RuntimeWorkspaceSelectors['matchWorktreeSelector']>
  ): ReturnType<RuntimeWorkspaceSelectors['matchWorktreeSelector']>

  protected abstract visibleResolvedWorktreeSnapshot(
    snapshot: ResolvedWorktreeSnapshot
  ): ResolvedWorktreeSnapshot

  async listWorkspaceChildWorktrees(
    location: AgentSessionExecutionLocation
  ): Promise<WorkspaceChildWorktreeList> {
    const workspaceId = normalizeWorkspaceSessionKeyToWorkspaceId(location.workspaceId)
    if ((location.workspaceKind === 'folder') !== (folderIdOfSelector(workspaceId) !== undefined)) {
      return unavailableWorkspaceChildWorktrees()
    }
    return this.readWorkspaceChildWorktrees(`id:${workspaceId}`, location.executionHostId)
  }

  async listWorkspaceChildWorktreesForSelector(
    selector: string
  ): Promise<WorkspaceChildWorktreeList> {
    return this.readWorkspaceChildWorktrees(selector)
  }

  protected projectGroupChildReads() {
    return {
      listProjectGroupChildren: (selector: string) =>
        this.listWorkspaceChildWorktreesForSelector(selector),
      projectGroupCatalogRevision: () => this.resolvedWorktrees.generation
    }
  }

  private async readWorkspaceChildWorktrees(
    selector: string,
    requiredHostId?: ExecutionHostId
  ): Promise<WorkspaceChildWorktreeList> {
    const store = this.store
    if (!store) {
      return unavailableWorkspaceChildWorktrees()
    }
    const pendingAtScan = snapshotPendingWorktreeRemovals()
    try {
      const exactWorktreeId = folderIdOfSelector(selector)
        ? null
        : this.getValidatedExplicitWorktreeIdSelector(selector)
      const knownParent = exactWorktreeId
        ? null
        : await this.resolveWorkspaceSelector(selector, { matchFolders: true, requiredHostId })
      const parentId = exactWorktreeId ?? knownParent?.id
      if (!parentId) {
        return unavailableWorkspaceChildWorktrees()
      }
      const generation = this.resolvedWorktrees.generation
      const repos = workspaceChildWorktreeRepos(
        store,
        parentId,
        requiredHostId ?? knownParent?.hostId
      )
      const snapshot = await this.computeResolvedWorktrees(repos)
      const parent =
        knownParent ??
        this.matchWorktreeSelector(selector, snapshot.worktrees, parentId, requiredHostId)
      const result = projectWorkspaceChildWorktrees({
        store,
        parent,
        snapshot,
        visibleWorktrees: this.visibleResolvedWorktreeSnapshot(snapshot).worktrees,
        pendingAtScan
      })
      return result.status === 'complete' && generation !== this.resolvedWorktrees.generation
        ? { ...result, status: 'partial' }
        : result
    } catch {
      return unavailableWorkspaceChildWorktrees()
    }
  }
}
