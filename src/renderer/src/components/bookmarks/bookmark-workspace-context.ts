import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { bookmarkProjectForRepo } from '../../../../shared/project/bookmarks/bookmark-project'
import type { Repo } from '../../../../shared/repository/repo-types'
import { useAppStore } from '@/store'
import type { AgentSessionLaunchVerdict } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import type { AppState } from '@/store/types'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { selectFolderWorkspaceCopies } from '@/store/folder-workspaces/folder-workspace-record-index'
import { findFolderWorkspaceOwner } from '@/lib/workspace/ownership/folder-workspace-runtime-owner'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  folderIdOfSelector,
  worktreeWorkspaceKey
} from '../../../../shared/workspace/identity/workspace-scope'
import {
  combineBookmarkContext,
  workspaceBookmarkContext,
  workspaceBookmarkSources
} from '../../../../shared/project/bookmarks/workspace-bookmark-context'
import { lineageStoreKeyOfRow } from '../../../../shared/worktree/lineage/cross-store-lineage-resolution'
import { bookmarkLibraryForContext, useBookmarkState } from './bookmark-state'

export const bookmarkWorkspaceKeys = [
  'activeWorktreeId',
  'activeWorkspaceKey',
  'activeWorkspaceExecutionHostId',
  'worktreesByRepo',
  'folderWorkspaces',
  'detectedWorktreesByRepo',
  'floatingWorkspacePath',
  'repos',
  'projectGroups',
  'projects',
  'projectHostSetups',
  'settings',
  'runtimeEnvironments',
  'crossStoreLineageByStoreKey',
  'workspaceLineageByChildKey'
] as const
export type BookmarkWorkspaceState = Pick<AppState, (typeof bookmarkWorkspaceKeys)[number]>

export function bookmarkProjectForRepoRow(state: BookmarkWorkspaceState, repo: Repo) {
  const { projects, setups } = getProjectHostSetupProjectionFromState(state)
  return bookmarkProjectForRepo(repo, projects, setups)
}

export function bookmarkSourcesForWorkspace(
  state: BookmarkWorkspaceState,
  worktreeId: string,
  hostId?: ExecutionHostId
) {
  const row = findKnownWorktreeById(state, worktreeId, hostId)
  const folderId = folderIdOfSelector(worktreeId)
  const owner = hostId ?? row?.hostId
  const registrations = folderId || !row ? [] : state.repos.filter((repo) => repo.id === row.repoId)
  const owners = owner
    ? registrations.filter((repo) => getRepoExecutionHostId(repo) === owner)
    : registrations
  const repo = owners.length === 1 ? owners[0] : undefined
  if (!folderId && (!repo || (!hostId && registrations.length !== 1))) {
    return []
  }
  const key = worktreeWorkspaceKey(worktreeId)
  const storeKey = row ? lineageStoreKeyOfRow(row) : undefined
  const crossStoreParent =
    storeKey !== undefined && state.crossStoreLineageByStoreKey?.[storeKey]?.[key]
  const edge = row && !folderId ? state.workspaceLineageByChildKey?.[key] : undefined
  const parentFolderId =
    edge &&
    (edge.childInstanceId ? edge.childInstanceId === row?.instanceId : registrations.length === 1)
      ? folderIdOfSelector(edge.parentWorkspaceKey)
      : undefined
  const parents = parentFolderId ? selectFolderWorkspaceCopies(state, parentFolderId) : []
  const folder = folderId
    ? findFolderWorkspaceOwner(state, folderId, hostId)
    : parents.length === 1
      ? parents[0]
      : undefined
  const parentMatches = folder && (!edge?.parentInstanceId || edge.parentInstanceId === folder.id)
  const activeFolder = parentMatches && !('isArchived' in folder && folder.isArchived === true)
  return workspaceBookmarkSources({
    repo,
    project: repo ? bookmarkProjectForRepoRow(state, repo) : undefined,
    membershipScopeId:
      folderId || (row?.instanceId && !crossStoreParent && (!parentFolderId || activeFolder))
        ? row?.projectGroupScopeId
        : (row?.projectGroupScopeId ?? null),
    parentGroupId: activeFolder && !crossStoreParent ? folder.projectGroupId : undefined,
    groupName: (id) => {
      const groups = state.projectGroups?.filter((group) => group.id === id)
      return groups?.length === 1 ? groups[0].name : undefined
    }
  })
}

export function readWorkspaceBookmarkContext(
  state: BookmarkWorkspaceState,
  worktreeId: string,
  hostId?: ExecutionHostId
): string {
  const library = bookmarkLibraryForContext(useBookmarkState.getState())
  return library
    ? workspaceBookmarkContext(library, bookmarkSourcesForWorkspace(state, worktreeId, hostId))
    : ''
}

export function workspaceBookmarkLaunchPrompt(
  verdict: Pick<
    AgentSessionLaunchVerdict,
    'resumeFrom' | 'forkFrom' | 'preparePrompt' | 'prompt' | 'promptDelivery'
  >,
  worktreeId: string,
  hostId?: ExecutionHostId
): Pick<AgentSessionLaunchVerdict, 'prompt' | 'promptDelivery'> {
  if (verdict.resumeFrom || verdict.forkFrom || verdict.preparePrompt) {
    return {}
  }
  const context = readWorkspaceBookmarkContext(useAppStore.getState(), worktreeId, hostId)
  return context
    ? {
        prompt: combineBookmarkContext(verdict.prompt ?? '', context),
        promptDelivery: verdict.prompt?.trim() ? verdict.promptDelivery : 'draft'
      }
    : {}
}

export function readBookmarkProjectForRepo(repo: Repo) {
  return bookmarkProjectForRepoRow(useAppStore.getState(), repo)
}

export function readBrowserBookmarkSources(worktreeId: string) {
  const state = useAppStore.getState()
  return bookmarkSourcesForWorkspace(
    state,
    worktreeId,
    state.activeWorkspaceExecutionHostId ?? undefined
  )
}
