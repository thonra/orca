import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import { bookmarkProjectForRepo } from '../../shared/project/bookmarks/bookmark-project'
import {
  bookmarkProjectIdentities,
  followBookmarkProjects
} from '../../shared/project/bookmarks/bookmark-project-succession'
import {
  workspaceBookmarkContext,
  workspaceBookmarkSources
} from '../../shared/project/bookmarks/workspace-bookmark-context'
import {
  folderIdOfSelector,
  worktreeWorkspaceKey
} from '../../shared/workspace/identity/workspace-scope'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { TerminalWorkspaceLaunchScope } from '../runtime/orchestration/terminal-authority/structured-sessions/runtime-legacy-worker-terminal-recovery-types'
import { readBookmarkLibrary } from './bookmark-library'

function launchSources(store: RuntimeStore, workspace: TerminalWorkspaceLaunchScope) {
  const groups = store.getProjectGroups?.() ?? []
  const groupName = (id: string): string | undefined => {
    const matches = groups.filter((group) => group.id === id)
    return matches.length === 1 ? matches[0].name : undefined
  }
  const folder = workspace.folderWorkspace
  if (folder) {
    return workspaceBookmarkSources({
      repo: undefined,
      project: undefined,
      membershipScopeId: undefined,
      parentGroupId: !folder.isArchived ? folder.projectGroupId : undefined,
      groupName
    })
  }

  const { repo, executionHostId, resolvedWorktree } = workspace
  if (!repo || !executionHostId || getRepoExecutionHostId(repo) !== executionHostId) {
    return []
  }
  const registrations = store.getRepos().filter((entry) => entry.id === repo.id)
  if (
    registrations.filter((entry) => getRepoExecutionHostId(entry) === executionHostId).length !== 1
  ) {
    return []
  }

  const uniqueOwner = registrations.length === 1
  const row = store.getWorktreeMetaForHost?.(workspace.id, executionHostId, {
    requireUnambiguous: true
  })
  const rowMatches =
    row && (!resolvedWorktree?.instanceId || row.instanceId === resolvedWorktree.instanceId)
  const childKey = worktreeWorkspaceKey(workspace.id)
  const edge = store.getWorkspaceLineage?.(childKey)
  const rawOwner = store.getWorktreeMeta(workspace.id)?.hostId
  const ownsEdge = rawOwner === executionHostId || (!rawOwner && uniqueOwner)
  const folderId = edge && ownsEdge ? folderIdOfSelector(edge.parentWorkspaceKey) : undefined
  const parentRows = folderId
    ? (store.getFolderWorkspaces?.() ?? []).filter((entry) => entry.id === folderId)
    : []
  const parent = parentRows.length === 1 ? parentRows[0] : undefined
  const parentMatches =
    parent &&
    edge &&
    rowMatches &&
    (edge.childInstanceId ? edge.childInstanceId === row.instanceId : uniqueOwner) &&
    (!edge.parentInstanceId || edge.parentInstanceId === parent.id)
  const unresolvedParent =
    !!store.getCrossStoreWorkspaceLineage?.(childKey) ||
    (ownsEdge && !!folderId && (!parentMatches || parent.isArchived))
  return workspaceBookmarkSources({
    repo,
    project: bookmarkProjectForRepo(
      repo,
      store.getProjects?.() ?? [],
      store.getProjectHostSetups?.() ?? []
    ),
    membershipScopeId:
      rowMatches && (!unresolvedParent || row.projectGroupScopeId !== undefined)
        ? row.projectGroupScopeId
        : null,
    parentGroupId: parentMatches && !parent.isArchived ? parent.projectGroupId : undefined,
    groupName
  })
}

export async function bookmarkContextForLaunch(
  store: RuntimeStore,
  workspace: TerminalWorkspaceLaunchScope
): Promise<string> {
  try {
    const directory = store.getProfileStorageDirectory?.()
    const sources = directory ? launchSources(store, workspace) : []
    if (!directory || !sources.length) {
      return ''
    }
    const library = await readBookmarkLibrary(directory)
    // The desktop window saves this move; a launch can come first.
    const information = followBookmarkProjects(
      library.information,
      bookmarkProjectIdentities(store.getProjects?.() ?? [], store.getRepos())
    )
    return workspaceBookmarkContext({ ...library, information }, sources)
  } catch {
    console.warn('[bookmarks] Optional workspace context could not be read for an agent launch.')
    return ''
  }
}
