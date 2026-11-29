import { getProjectHostSetupProjectionFromState } from '@/store/projects/project-host-setup-selector'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { bookmarkProjectForRepo } from '../../../../shared/project/bookmarks/bookmark-project'
import type { Repo } from '../../../../shared/repository/repo-types'
import { useAppStore } from '@/store'
import type { AgentSessionLaunchVerdict } from '@/lib/agent-session/launch/routing/agent-session-launch-plan'
import type { AppState } from '@/store/types'
import { findKnownWorktreeById } from '@/store/slices/worktrees/listing/detected-worktree-meta'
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
import { useBookmarkState } from './bookmark-state'

export function bookmarkProjectForRepoRow(state: AppState, repo: Repo) {
  const { projects, setups } = getProjectHostSetupProjectionFromState(state)
  return bookmarkProjectForRepo(repo, projects, setups)
}

export function bookmarkSourcesForWorkspace(
  state: AppState,
  worktreeId: string,
  hostId?: ExecutionHostId
) {
  const row = findKnownWorktreeById(state, worktreeId, hostId)
  const folderId = folderIdOfSelector(worktreeId)
  const owner = hostId ?? row?.hostId
  const repos =
    folderId || !row
      ? []
      : state.repos.filter(
          (repo) => repo.id === row.repoId && (!owner || getRepoExecutionHostId(repo) === owner)
        )
  const repo = repos.length === 1 ? repos[0] : undefined
  const edge =
    row && !folderId
      ? state.workspaceLineageByChildKey?.[worktreeWorkspaceKey(worktreeId)]
      : undefined
  const parentFolderId =
    edge && (!edge.childInstanceId || edge.childInstanceId === row?.instanceId)
      ? folderIdOfSelector(edge.parentWorkspaceKey)
      : undefined
  const actualFolderId = folderId ?? parentFolderId
  const folder = actualFolderId ? findFolderWorkspaceOwner(state, actualFolderId, hostId) : null
  return workspaceBookmarkSources({
    repo,
    project: repo ? bookmarkProjectForRepoRow(state, repo) : undefined,
    membershipScopeId: row?.projectGroupScopeId,
    parentGroupId:
      folder && !('isArchived' in folder && folder.isArchived === true)
        ? folder.projectGroupId
        : undefined,
    groupName: (id) => {
      const groups = state.projectGroups?.filter((group) => group.id === id)
      return groups?.length === 1 ? groups[0].name : undefined
    }
  })
}

export function readWorkspaceBookmarkContext(
  state: AppState,
  worktreeId: string,
  hostId?: ExecutionHostId
): string {
  const library = useBookmarkState.getState().library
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
