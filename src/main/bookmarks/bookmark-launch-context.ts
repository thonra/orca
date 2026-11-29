import { bookmarkProjectForRepo } from '../../shared/project/bookmarks/bookmark-project'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { readBookmarkLibrary } from './bookmark-library'
import {
  workspaceBookmarkContext,
  workspaceBookmarkSources
} from '../../shared/project/bookmarks/workspace-bookmark-context'
import {
  folderIdOfSelector,
  worktreeWorkspaceKey
} from '../../shared/workspace/identity/workspace-scope'
import { splitWorktreeId } from '../../shared/worktree/id'

export async function bookmarkContextForLaunch(
  store: RuntimeStore,
  worktreeId: string
): Promise<string> {
  const directory = store.getProfileStorageDirectory?.()
  if (!directory) {
    return ''
  }
  const folderId = folderIdOfSelector(worktreeId)
  const parsed = splitWorktreeId(worktreeId)
  const repo = !folderId && parsed ? store.getRepo(parsed.repoId) : undefined
  const row = repo ? store.getWorktreeMeta(worktreeId) : undefined
  const edge = repo ? store.getWorkspaceLineage?.(worktreeWorkspaceKey(worktreeId)) : undefined
  const parentFolderId =
    edge && (!edge.childInstanceId || edge.childInstanceId === row?.instanceId)
      ? folderIdOfSelector(edge.parentWorkspaceKey)
      : undefined
  const actualFolderId = folderId ?? parentFolderId
  const folder = actualFolderId ? store.getFolderWorkspace?.(actualFolderId) : undefined
  const sources = workspaceBookmarkSources({
    repo,
    project: repo
      ? bookmarkProjectForRepo(
          repo,
          store.getProjects?.() ?? [],
          store.getProjectHostSetups?.() ?? []
        )
      : undefined,
    membershipScopeId: row?.projectGroupScopeId,
    parentGroupId: folder && !folder.isArchived ? folder.projectGroupId : undefined,
    groupName: (id) => store.getProjectGroups?.().find((group) => group.id === id)?.name
  })
  return sources.length
    ? workspaceBookmarkContext(await readBookmarkLibrary(directory), sources)
    : ''
}
