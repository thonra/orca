import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { createRepoRowExecutionHostLookup } from '../../../../shared/execution-host/worktree-execution-host-resolution'
import { projectMatchesRepo } from '../../../../shared/project/project-repo-match'
import { getRepoHostIdentity } from '../../../../shared/repository/repo-host-identity'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  folderIdOfSelector,
  parseWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../../shared/workspace/identity/workspace-scope'
import type {
  WorkspaceChildWorktree,
  WorkspaceChildWorktreeList
} from '../../../../shared/worktree/catalog/workspace-child-worktrees'
import { getWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { splitWorktreeId, worktreeIdentityKey } from '../../../../shared/worktree/id'
import {
  lineageStoreKeyOfRow,
  OWN_LINEAGE_STORE_KEY
} from '../../../../shared/worktree/lineage/cross-store-lineage-resolution'
import { folderLineageEdgeOf } from '../../../../shared/worktree/lineage/folder-lineage-parents'
import {
  getSameStoreLineageParent,
  resolveLineageParentsByPolicy
} from '../../../../shared/worktree/lineage/workspace-lineage-graph'
import type { Worktree } from '../../../../shared/worktree/types'
import { projectPendingWorktreeRemovals } from '../../../workspaces/removal/worktree-removal-listing'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { ResolvedWorktreeSnapshot } from './runtime-resolved-worktree-cache'
import { runtimeVisibleFolderWorkspaces, runtimeVisibleRepos } from './runtime-visible-catalog'
import { resolveWorktreeHostRouting } from './worktree-launch-host-repo'

export function unavailableWorkspaceChildWorktrees(): WorkspaceChildWorktreeList {
  return { coverage: 'current-store', status: 'unavailable', worktrees: [] }
}

export function workspaceChildWorktreeRepos(
  store: RuntimeStore,
  parentId: string,
  requiredHostId: ExecutionHostId | undefined
): Repo[] {
  const repoIds = new Set<string>()
  const addWorktree = (id: string): void => {
    const parts = splitWorktreeId(id)
    if (parts) {
      repoIds.add(parts.repoId)
    }
  }
  const isFolder = folderIdOfSelector(parentId) !== undefined
  if (isFolder) {
    for (const link of Object.values(store.getAllWorkspaceLineage?.() ?? {})) {
      const child = parseWorkspaceKey(link.childWorkspaceKey)
      if (link.parentWorkspaceKey === parentId && child?.type === 'worktree') {
        addWorktree(child.worktreeId)
      }
    }
  } else {
    const key = worktreeIdentityKey(parentId)
    const links = store.getAllWorktreeLineage?.() ?? {}
    const byIdentity = new Map(
      Object.values(links).map((link) => [worktreeIdentityKey(link.worktreeId), link])
    )
    addWorktree(parentId)
    for (const link of Object.values(links)) {
      if (worktreeIdentityKey(link.parentWorktreeId) === key) {
        addWorktree(link.worktreeId)
      }
    }
    // A direct child's only possible cycle goes through the queried parent's ancestors.
    const seen = new Set<string>()
    let ancestor = byIdentity.get(key)
    while (ancestor && !seen.has(ancestor.worktreeId)) {
      seen.add(ancestor.worktreeId)
      addWorktree(ancestor.parentWorktreeId)
      ancestor = byIdentity.get(worktreeIdentityKey(ancestor.parentWorktreeId))
    }
  }
  return store.getRepos().filter((repo) => {
    const hostId = getRepoExecutionHostId(repo)
    return (
      repoIds.has(repo.id) &&
      parseExecutionHostId(hostId)?.kind !== 'runtime' &&
      (isFolder || requiredHostId === undefined || hostId === requiredHostId)
    )
  })
}

export function projectWorkspaceChildWorktrees(input: {
  store: RuntimeStore
  parent: Worktree
  snapshot: ResolvedWorktreeSnapshot
  visibleWorktrees: readonly Worktree[]
  pendingAtScan: Parameters<typeof projectPendingWorktreeRemovals>[3]
}): WorkspaceChildWorktreeList {
  const { store, parent, snapshot, visibleWorktrees, pendingAtScan } = input
  const folderId = folderIdOfSelector(parent.id)
  const worktreeLineage = store.getAllWorktreeLineage?.()
  const workspaceLineage = store.getAllWorkspaceLineage?.()
  if (folderId ? !workspaceLineage : !worktreeLineage) {
    return unavailableWorkspaceChildWorktrees()
  }

  const visible = new Set<string>(visibleWorktrees.map(getWorktreeHostIdentity))
  const activeRows = projectPendingWorktreeRemovals(
    snapshot.worktrees,
    (row) => row.id,
    false,
    pendingAtScan
  ).filter(
    (row) => !row.isArchived && !row.removing && lineageStoreKeyOfRow(row) === OWN_LINEAGE_STORE_KEY
  )
  const rowsByIdentity = new Map<string, Worktree>(
    activeRows.map((row) => [getWorktreeHostIdentity(row), row])
  )
  const parentIdentity = getWorktreeHostIdentity(parent)
  const parentRow = rowsByIdentity.get(parentIdentity)
  if (folderId) {
    if (
      parent.isArchived ||
      lineageStoreKeyOfRow(parent) !== OWN_LINEAGE_STORE_KEY ||
      store.getFolderWorkspaces?.().filter((folder) => folder.id === folderId).length !== 1 ||
      !runtimeVisibleFolderWorkspaces(store).some((folder) => folder.id === folderId)
    ) {
      return unavailableWorkspaceChildWorktrees()
    }
    rowsByIdentity.set(parentIdentity, parent)
  } else if (
    !parentRow ||
    !parentRow.instanceId ||
    parentRow.instanceId !== parent.instanceId ||
    !visible.has(parentIdentity)
  ) {
    return unavailableWorkspaceChildWorktrees()
  }

  const gitLineage = worktreeLineage ?? {}
  const parents = resolveLineageParentsByPolicy(rowsByIdentity, {
    sameStoreParentOf: (row) => {
      // An in-flight scan may carry an older inline link. Recheck the stored edge before using it.
      const edge = gitLineage[row.id]
      return edge && edge.worktreeInstanceId === row.instanceId
        ? getSameStoreLineageParent(row, gitLineage, rowsByIdentity)
        : undefined
    },
    folderRecordOf: (row) =>
      folderLineageEdgeOf(workspaceLineage?.[worktreeWorkspaceKey(row.id)], row.instanceId)
  })
  const repos = store.getRepos()
  const repoOwners = createRepoRowExecutionHostLookup(repos)
  const projects = store.getProjects?.() ?? []
  const identitiesWithTwins = duplicateSelectors(activeRows)
  let partial = hasUnverifiedRelatedRepos(input)
  const worktrees: WorkspaceChildWorktree[] = []
  for (const [identity, resolvedParent] of parents) {
    if (getWorktreeHostIdentity(resolvedParent) !== parentIdentity || !visible.has(identity)) {
      continue
    }
    const row = rowsByIdentity.get(identity)!
    const owner = resolveWorktreeHostRouting(repos, row, repoOwners)
    if (
      owner.kind !== 'resolved' ||
      !owner.repo ||
      !row.identity ||
      identitiesWithTwins.has(row.identity.key)
    ) {
      partial = true
      continue
    }
    if (isFolderRepo(owner.repo)) {
      continue
    }
    const project =
      projects.find(({ id }) => id === row.projectId) ??
      projects.find((candidate) => projectMatchesRepo(candidate, row.repoId))
    worktrees.push({
      name: row.displayName,
      project: project?.displayName ?? owner.repo.displayName,
      executionHostId: owner.hostId,
      path: row.path,
      selector: `identity:${row.identity.key}`
    })
  }
  worktrees.sort(
    (left, right) =>
      left.name.localeCompare(right.name) || left.selector.localeCompare(right.selector)
  )
  return { coverage: 'current-store', status: partial ? 'partial' : 'complete', worktrees }
}

function hasUnverifiedRelatedRepos({
  store,
  parent,
  snapshot
}: Pick<
  Parameters<typeof projectWorkspaceChildWorktrees>[0],
  'store' | 'parent' | 'snapshot'
>): boolean {
  if (!snapshot.unverifiedRepoKeys?.size) {
    return false
  }
  const repoIds = new Set<string>()
  const folderId = folderIdOfSelector(parent.id)
  if (folderId) {
    for (const link of Object.values(store.getAllWorkspaceLineage?.() ?? {})) {
      if (
        link.parentWorkspaceKey === parent.id &&
        (!link.parentInstanceId || link.parentInstanceId === folderId)
      ) {
        const childKey = parseWorkspaceKey(link.childWorkspaceKey)
        const child = childKey?.type === 'worktree' ? splitWorktreeId(childKey.worktreeId) : null
        if (child) {
          repoIds.add(child.repoId)
        }
      }
    }
  } else {
    repoIds.add(parent.repoId)
    for (const link of Object.values(store.getAllWorktreeLineage?.() ?? {})) {
      if (
        link.parentWorktreeId === parent.id &&
        link.parentWorktreeInstanceId === parent.instanceId
      ) {
        const child = splitWorktreeId(link.worktreeId)
        if (child) {
          repoIds.add(child.repoId)
        }
      }
    }
  }
  return runtimeVisibleRepos(store).some(
    (repo) =>
      repoIds.has(repo.id) &&
      (folderId !== undefined || getRepoExecutionHostId(repo) === parent.hostId) &&
      snapshot.unverifiedRepoKeys?.has(getRepoHostIdentity(repo))
  )
}

function duplicateSelectors(rows: readonly Worktree[]): ReadonlySet<string> {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const { identity } of rows) {
    if (!identity) {
      continue
    }
    if (seen.has(identity.key)) {
      duplicates.add(identity.key)
    }
    seen.add(identity.key)
  }
  return duplicates
}
