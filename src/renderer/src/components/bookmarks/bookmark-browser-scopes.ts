import type { AppState } from '@/store/types'
import { catalogOwnsHost } from '@/store/project-groups/project-group-owner-routing'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getActiveSidebarWorkspaceId } from '../../../../shared/workspace/identity/workspace-scope'
import { hasProjectGroup } from '../../../../shared/project/groups/project-group-membership'
import { isGitRepoKind } from '../../../../shared/repository/repo-kind'
import {
  bookmarkProjectForRepoRow,
  bookmarkSourcesForWorkspace
} from './bookmark-workspace-context'

type BookmarkSource = ReturnType<typeof bookmarkSourcesForWorkspace>[number]

export function browserBookmarkScopes(state: AppState): BookmarkSource[] {
  const workspaceId = getActiveSidebarWorkspaceId(state.activeWorkspaceKey, state.activeWorktreeId)
  if (!workspaceId) {
    return []
  }
  const sources = bookmarkSourcesForWorkspace(
    state,
    workspaceId,
    state.activeWorkspaceExecutionHostId ?? undefined
  )
  const group = sources.find(({ scope }) => scope.kind === 'group')
  const groupRecord = state.projectGroups.find(({ id }) => id === group?.scope.id)
  if (!group || !groupRecord) {
    return sources
  }

  const hostId = getRepoExecutionHostId(groupRecord)
  const projects = new Map<string, BookmarkSource>()
  for (const repo of state.repos) {
    if (
      !isGitRepoKind(repo) ||
      !hasProjectGroup(repo, group.scope.id) ||
      !catalogOwnsHost(hostId, getRepoExecutionHostId(repo))
    ) {
      continue
    }
    const project = bookmarkProjectForRepoRow(state, repo)
    if (project && !projects.has(project.id)) {
      projects.set(project.id, {
        scope: { kind: 'project', id: project.id },
        name: project.displayName
      })
    }
  }
  const active = sources.find(({ scope }) => scope.kind === 'project')
  const eligibleActive = active && projects.get(active.scope.id)
  if (eligibleActive) {
    projects.delete(eligibleActive.scope.id)
    return [group, eligibleActive, ...projects.values()]
  }
  return [group, ...projects.values()]
}
