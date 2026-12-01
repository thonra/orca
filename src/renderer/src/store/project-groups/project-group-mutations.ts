import { createProjectGroupMembershipActions } from './project-group-membership-actions'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  initializeNewRootProjectGroupOrder,
  projectGroupMutationRpcOptions
} from './project-group-update-persistence'
import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { ProjectGroup } from '../../../../shared/project/groups/project-group-types'
import { selectProjectGroupRemovalTargets } from './project-group-removal-targets'
import {
  projectGroupMatchesOwnerHost,
  resolveProjectGroupOwnerHostId,
  runtimeTargetForProjectGroupOwner
} from './project-group-owner-routing'
import { findRepoForHost, repoMatchesHostIdentity } from '../repos/repo-host-identity'
import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '../../runtime/rpc/targets/runtime-client-target'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { ProjectRemovalFailure, RepoSlice } from '../repos/repo-state'
import { applyProjectGroupDeleteCascade } from './project-group-removal-state'
import { adoptFromEndpoint } from '../host-catalog/endpoint-catalog-adoption'
import { claimHostCatalogFence } from '../host-catalog/host-catalog-fence'
import {
  botProjectGroupKey,
  projectGroupRef,
  pruneBotProjectGroups
} from '../../../../shared/bots/bot-project-groups'
import { PROJECT_GROUP_CREATE_ID_RUNTIME_CAPABILITY } from '../../../../shared/project/groups/project-group-order-capability'

export type ProjectGroupCreateOptions = {
  throwOnError?: boolean
  creationId?: string
  expectedEnvironmentRuntimeId?: string
  expectedEnvironmentPairingRevision?: number
}

export type ProjectGroupCreator = (
  name: string,
  hostId: ExecutionHostId,
  defaultWorkingDirectory?: string,
  options?: ProjectGroupCreateOptions
) => Promise<ProjectGroup | null>

export function createProjectGroupMutationActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<
  RepoSlice,
  | 'createProjectGroup'
  | 'updateProjectGroup'
  | 'deleteProjectGroup'
  | 'deleteProjectGroupWithContainedProjects'
  | 'moveProjectToGroup'
  | 'updateProjectGroupMembership'
> {
  return {
    createProjectGroup: async (name, hostId, defaultWorkingDirectory, options) => {
      try {
        const target = ipcOrRuntimeTargetForHostId(hostId)
        if (!target) {
          return null
        }
        const creationId = options?.creationId
        const args = {
          name,
          createdFrom: 'manual' as const,
          ...(creationId ? { creationId } : {}),
          ...(defaultWorkingDirectory === undefined ? {} : { defaultWorkingDirectory })
        }
        const rpcOptions = projectGroupMutationRpcOptions(
          args,
          defaultWorkingDirectory !== undefined
        )
        const alreadyListed =
          creationId &&
          get().projectGroups.some((entry) =>
            projectGroupMatchesOwnerHost(entry, creationId, hostId)
          )
        const group =
          target.kind === 'local'
            ? await window.api.projectGroups.create(args)
            : (
                await callRuntimeRpc<{ group: ProjectGroup }>(
                  target,
                  'projectGroup.create',
                  args,
                  creationId
                    ? {
                        ...rpcOptions,
                        expectedEnvironmentRuntimeId: options?.expectedEnvironmentRuntimeId,
                        expectedEnvironmentPairingRevision:
                          options?.expectedEnvironmentPairingRevision,
                        paramsForStatus: (status) => {
                          if (
                            !status?.capabilities?.includes(
                              PROJECT_GROUP_CREATE_ID_RUNTIME_CAPABILITY
                            )
                          ) {
                            throw new Error('project_group_draft_host_unsupported')
                          }
                          return rpcOptions.paramsForStatus?.(status) ?? args
                        }
                      }
                    : rpcOptions
                )
              ).group
        if (creationId && group.id !== creationId) {
          throw new Error('project_group_save_unconfirmed')
        }
        const orderedGroup = alreadyListed
          ? group
          : await initializeNewRootProjectGroupOrder(target, group, get())
        const ownedGroup = adoptFromEndpoint(target, { kind: 'projectGroup', row: orderedGroup })
        const ownerHostId = getRepoExecutionHostId(ownedGroup)
        claimHostCatalogFence(get, 'project-groups', target)
        set((s) => {
          const existing = s.projectGroups.find((entry) =>
            projectGroupMatchesOwnerHost(entry, ownedGroup.id, ownerHostId)
          )
          if (existing && orderedGroup === group) {
            return s
          }
          // Keep newer catalog fields, but include the order confirmed after that refresh.
          const { rootProjectOrder, tabOrder } = ownedGroup
          const nextGroup = existing ? { ...existing, rootProjectOrder, tabOrder } : ownedGroup
          return {
            projectGroups: existing
              ? s.projectGroups.map((entry) => (entry === existing ? nextGroup : entry))
              : [...s.projectGroups, nextGroup],
            folderWorkspacePathStatuses: {}
          }
        })
        return ownedGroup
      } catch (err) {
        if (options?.throwOnError) {
          throw err
        }
        console.error('Failed to create project group:', err)
        return null
      }
    },

    updateProjectGroup: (groupId, updates, options) =>
      get().updateProjectGroups([{ groupId, updates, hostId: options?.hostId }], options),

    deleteProjectGroup: async (groupId, options) => {
      try {
        const ownerHostId = resolveProjectGroupOwnerHostId(get(), groupId, options?.hostId)
        const target = runtimeTargetForProjectGroupOwner(get(), groupId, options?.hostId)
        if (!target) {
          return false
        }
        const deleted =
          target.kind === 'local'
            ? await window.api.projectGroups.delete({ groupId })
            : (
                await callRuntimeRpc<{ deleted: boolean }>(
                  target,
                  'projectGroup.delete',
                  { groupId },
                  { timeoutMs: 15_000 }
                )
              ).deleted
        if (!deleted) {
          return false
        }
        claimHostCatalogFence(get, 'project-groups', target)
        set((s) => {
          const next = applyProjectGroupDeleteCascade(s, groupId, ownerHostId)
          const retained = new Set(next.projectGroups)
          const deletedKeys = new Set(
            s.projectGroups
              .filter((group) => !retained.has(group))
              .map((group) => botProjectGroupKey(projectGroupRef(group)))
          )
          return {
            ...next,
            botProjectGroups: pruneBotProjectGroups(s.botProjectGroups, (ref) =>
              deletedKeys.has(botProjectGroupKey(ref))
            )
          }
        })
        return true
      } catch (err) {
        console.error('Failed to delete project group:', err)
        return false
      }
    },

    deleteProjectGroupWithContainedProjects: async (groupId, options) => {
      const ownerHostId = resolveProjectGroupOwnerHostId(get(), groupId, options.hostId)
      const targets = selectProjectGroupRemovalTargets(
        get().projectGroups,
        get().repos,
        groupId,
        ownerHostId
      )
      const requestedProjectIds = options.removeContainedProjects ? targets.projectIds : []
      if (!targets.groupExists) {
        return {
          status: 'missing-group',
          groupId,
          requestedProjectIds,
          removedProjectIds: [],
          failedProjectRemovals: []
        }
      }

      const deleted = await get().deleteProjectGroup(groupId, {
        hostId: ownerHostId ?? undefined
      })
      if (!deleted) {
        return {
          status: 'group-delete-failed',
          groupId,
          requestedProjectIds,
          removedProjectIds: [],
          failedProjectRemovals: []
        }
      }

      if (!options.removeContainedProjects) {
        return {
          status: 'deleted-group',
          groupId,
          requestedProjectIds,
          removedProjectIds: [],
          failedProjectRemovals: []
        }
      }

      const removedProjectIds: string[] = []
      const failedProjectRemovals: ProjectRemovalFailure[] = []
      // Cascade captured members by host; same-ID rows outside this group on other hosts must survive.
      const membersById = new Map<string, Repo[]>()
      for (const member of targets.projects) {
        const row = findRepoForHost(get().repos, member.id, { hostId: member.hostId })
        if (row) {
          membersById.set(member.id, [...(membersById.get(member.id) ?? []), row])
        }
      }
      for (const projectId of new Set(targets.projectIds)) {
        const members = membersById.get(projectId) ?? []
        // Why: an unstamped group already routes to the focused host, so only that host's member is removed.
        const focusedMember = ownerHostId
          ? null
          : findRepoForHost(members, projectId, { settings: get().settings })
        const removable = ownerHostId ? members : focusedMember ? [focusedMember] : []
        const removableHostIds = removable.map((row) => getRepoExecutionHostId(row))
        for (const hostId of removableHostIds) {
          try {
            await get().removeProject(projectId, {
              hostId,
              confirmedDiscards: options.confirmedDiscards
            })
          } catch (err) {
            console.error('Failed to remove contained project:', err)
          }
        }
        // Why: an ambiguous unstamped member with no focused-host row was left in place, so it counts as remaining.
        const stillExists =
          (members.length > 0 && removableHostIds.length === 0) ||
          removableHostIds.some((hostId) =>
            get().repos.some((repo) => repoMatchesHostIdentity(repo, projectId, hostId))
          )
        if (stillExists) {
          failedProjectRemovals.push({
            projectId,
            reason: 'Project remained in Orca after removeProject completed.'
          })
        } else {
          removedProjectIds.push(projectId)
        }
      }

      return {
        status: 'deleted-group',
        groupId,
        requestedProjectIds,
        removedProjectIds,
        failedProjectRemovals
      }
    },

    ...createProjectGroupMembershipActions(set, get)
  }
}
