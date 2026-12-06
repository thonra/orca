import type { StateCreator } from 'zustand'
import { readIpcErrorMessage } from '@/runtime/errors/ipc-error'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '../../runtime/rpc/targets/runtime-client-target'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { ProjectGroupMembershipMutation } from '../../../../shared/project/groups/project-group-types'
import { hasProjectGroup } from '../../../../shared/project/groups/project-group-membership'
import type { RepoHostTarget } from '../../../../shared/repository/repo-host-identity'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { AppState } from '../types'
import { adoptFromEndpoint } from '../host-catalog/endpoint-catalog-adoption'
import { mergeProjectCompatibilityForHostRepoChange } from '../repos/repo-catalog-identity'
import { isSameRepoRow } from '../repos/repo-host-identity'
import type { RepoSlice } from '../repos/repo-state'
import { isProjectGroupJoinableFromCatalog } from './project-group-owner-routing'

function notifyProjectGroupOnOtherHost(): void {
  toast.error(
    translate('auto.store.slices.repos.moveToGroupOtherHost', 'Could not move project to group'),
    {
      description: translate(
        'auto.store.slices.repos.moveToGroupOtherHostDesc',
        'The computer this project runs on does not have this group. A project can only join groups saved on its own computer.'
      )
    }
  )
}

function notifyProjectMoveFailed(error?: unknown): void {
  toast.error(translate('auto.store.slices.repos.moveProjectFailed', 'Could not move project'), {
    description: readIpcErrorMessage(error)
  })
}

export function createProjectGroupMembershipActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<RepoSlice, 'moveProjectToGroup' | 'updateProjectGroupMembership'> {
  async function persistMembership(
    project: RepoHostTarget,
    groupId: string | null,
    order?: number,
    mutation?: ProjectGroupMembershipMutation,
    options?: { errorFeedback?: 'toast' | 'silent' }
  ): Promise<boolean> {
    const refuseMove = (notify: () => void): false => {
      if (options?.errorFeedback !== 'silent') {
        notify()
      }
      return false
    }
    try {
      const repo = get().repos.find((candidate) => isSameRepoRow(candidate, project))
      const repoHostId = repo ? getRepoExecutionHostId(repo) : null
      const target = repoHostId ? ipcOrRuntimeTargetForHostId(repoHostId) : null
      if (!repo || !repoHostId || !target) {
        return refuseMove(notifyProjectMoveFailed)
      }
      if (
        groupId &&
        mutation?.kind !== 'remove' &&
        !isProjectGroupJoinableFromCatalog(get().projectGroups, groupId, target)
      ) {
        return refuseMove(notifyProjectGroupOnOtherHost)
      }
      const moved = mutation
        ? target.kind === 'local'
          ? await window.api.projectGroups.updateMembership({
              repo: repo.id,
              hostId: repoHostId,
              mutation
            })
          : (
              await callRuntimeRpc<{ repo: Repo | null }>(
                target,
                'projectGroup.updateMembership',
                { repo: repo.id, mutation, connectionId: repo.connectionId ?? null },
                { timeoutMs: 15_000 }
              )
            ).repo
        : target.kind === 'local'
          ? await window.api.projectGroups.moveProject({
              projectId: repo.id,
              groupId,
              order,
              hostId: repoHostId
            })
          : (
              await callRuntimeRpc<{ repo: Repo | null }>(
                target,
                'projectGroup.moveProject',
                // Why connectionId: the server's own twins differ only by their SSH target there.
                { repo: repo.id, groupId, order, connectionId: repo.connectionId ?? null },
                { timeoutMs: 15_000 }
              )
            ).repo
      if (!moved) {
        return refuseMove(notifyProjectMoveFailed)
      }
      const ownedMoved = adoptFromEndpoint(target, { kind: 'repo', row: moved })
      const movedHostId = getRepoExecutionHostId(ownedMoved)
      set((s) => {
        const nextRepos = s.repos.map((candidate) =>
          isSameRepoRow(candidate, repo) ? ownedMoved : candidate
        )
        return {
          repos: nextRepos,
          ...mergeProjectCompatibilityForHostRepoChange({
            previous: { projects: s.projects, projectHostSetups: s.projectHostSetups },
            nextRepos,
            hostId: movedHostId
          }),
          folderWorkspacePathStatuses: {}
        }
      })
      // Why: hosts store an unknown group id as "no group" and still return the row (#13699).
      if (!mutation && groupId && !hasProjectGroup(moved, groupId)) {
        return refuseMove(notifyProjectGroupOnOtherHost)
      }
      return true
    } catch (err) {
      console.error('Failed to move repo to group:', err)
      return refuseMove(() => notifyProjectMoveFailed(err))
    }
  }
  return {
    moveProjectToGroup: (project, groupId, order, options) =>
      persistMembership(project, groupId, order, undefined, options),
    updateProjectGroupMembership: (project, mutation) =>
      persistMembership(project, mutation.groupId, undefined, mutation)
  }
}
