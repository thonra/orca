import {
  prepareFolderCreateProjectGroup,
  resolveFolderCreateProjectGroup
} from './runtime-folder-create-project-group'
import { createRuntimeMembershipUpdate } from './runtime-project-group-membership'
import { createRuntimeProjectGroup } from './runtime-project-group-create'
import { THREAD_HOME_REQUEST } from '../../../shared/folder-workspaces/thread-home'
import { ensureThreadHome, isThreadHomeAllocation } from './thread-home'
import type {
  RuntimeProjectGroupDependencies,
  FolderWorkspaceUpdates
} from './runtime-project-group-contract'
export type { RuntimeProjectGroupDependencies } from './runtime-project-group-contract'
import { projectGroupHookOwner } from '../../../shared/workspace-setup/hooks/workspace-hook-owner'
import { getEffectiveSetupRunPolicy } from '../../workspace-hooks/effective-hook-config'
import { getSetupConfig } from '../../../shared/workspace-setup/hooks/orca-hook-setup-config'
import type { FolderWorkspaceCreateResult } from '../../../shared/folder-workspaces/folder-workspace-create'
import type { RuntimeGroupFolderCreateInput } from '../workspaces/creation/runtime-group-folder-setup'
import { assertProjectGroupWorkingDirectoryUsable } from './project-group-working-directory'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import type {
  ProjectGroup,
  ProjectGroupMutation,
  ProjectGroupUpdate
} from '../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type {
  FolderWorkspacePathStatus,
  FolderWorkspacePathStatusRequest
} from '../../../shared/folder-workspaces/folder-workspace-path-status'
import {
  assertFolderWorkspacePathUsable,
  getFolderWorkspacePathStatus,
  getFolderWorkspacePathStatusForPath
} from '../../project-groups/folder-workspace-path-status'
import { FolderWorkspaceCreateRefusedError } from '../../project-groups/folder-workspace-create-refusal'
import {
  runtimeVisibleFolderWorkspace,
  runtimeVisibleFolderWorkspaces,
  runtimeVisibleProjectGroups
} from '../workspaces/catalog/runtime-visible-catalog'
import {
  assertUniqueIdWhenRequired,
  type FolderWorkspaceMutationOptions
} from './folder-workspace-unique-id-mutation'
import type {
  deleteFolderWorkspaceRow,
  FolderWorkspaceDeleteOptions
} from './folder-workspace-deletion'
import {
  assertWslMoveRepoWritable,
  isLocalWslMoveRow,
  shouldDropWslMoveProjectUpdate
} from '../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'

export class RuntimeProjectGroupController {
  readonly updateMembership = createRuntimeMembershipUpdate(() => this.deps)

  constructor(private readonly deps: RuntimeProjectGroupDependencies) {}

  listGroups(): ProjectGroup[] {
    return this.deps.getStore()?.getProjectGroups() ?? []
  }

  listFolderWorkspaces(): FolderWorkspace[] {
    return this.deps.getStore()?.getFolderWorkspaces?.() ?? []
  }

  /** What a client may list; `listGroups`/`listFolderWorkspaces` keep the full store. */
  listVisibleGroups(): ProjectGroup[] {
    return runtimeVisibleProjectGroups(this.deps.getStore())
  }

  listVisibleFolderWorkspaces(): FolderWorkspace[] {
    return runtimeVisibleFolderWorkspaces(this.deps.getStore())
  }

  getVisibleFolderWorkspace(folderWorkspaceId: string): FolderWorkspace | null {
    return runtimeVisibleFolderWorkspace(this.deps.getStore(), folderWorkspaceId)
  }

  async checkGroupHooks(groupId: string, options: { background?: boolean } = {}) {
    const group = this.listGroups().find((entry) => entry.id === groupId)
    const owner = group && projectGroupHookOwner(group)
    if (!owner) {
      throw new Error('folder_workspace_project_group_not_found')
    }
    const { RuntimeRepositoryHooksCommands } = await import('./runtime-repository-hooks-commands')
    const checked = await new RuntimeRepositoryHooksCommands({
      resolveRepo: async () => owner,
      readCreateSourceHooks: async () => undefined
    }).checkRepoHooks(groupId, options)
    return {
      ...checked,
      hookSettings: owner.hookSettings,
      setupRunPolicy: getEffectiveSetupRunPolicy(owner),
      setupConfig: getSetupConfig(owner, checked.hooks)
    }
  }

  createGroup(input: Parameters<typeof createRuntimeProjectGroup>[1]): Promise<ProjectGroup> {
    return createRuntimeProjectGroup(this.deps, input)
  }

  async updateGroup(groupId: string, updates: ProjectGroupUpdate): Promise<ProjectGroup | null> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    const folderPath = updates.defaultWorkingDirectory?.trim()
    if (folderPath) {
      const group = store.getProjectGroups?.().find((entry) => entry.id === groupId)
      if (!group) {
        return null
      }
      await assertProjectGroupWorkingDirectoryUsable(store, folderPath, group.connectionId, group)
    }
    const updated = store.updateProjectGroup(groupId, updates)
    if (updated) {
      this.deps.notifyReposChanged()
    }
    return updated
  }

  async deleteGroup(groupId: string): Promise<{ deleted: boolean }> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    const deleted = store.deleteProjectGroup(groupId)
    if (deleted) {
      this.deps.notifyReposChanged()
    }
    return { deleted }
  }

  async updateGroups(mutations: readonly ProjectGroupMutation[]): Promise<ProjectGroup[] | null> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    for (const { groupId, updates } of mutations) {
      const folderPath = updates.defaultWorkingDirectory?.trim()
      if (folderPath) {
        const group = store.getProjectGroups?.().find((entry) => entry.id === groupId)
        if (!group) {
          return null
        }
        await assertProjectGroupWorkingDirectoryUsable(store, folderPath, group.connectionId, group)
      }
    }
    const updated = store.updateProjectGroups(mutations)
    if (updated?.length) {
      this.deps.notifyReposChanged()
    }
    return updated
  }

  async moveProject(
    repoSelector: string,
    groupId: string | null,
    order?: number,
    connectionId?: string | null
  ): Promise<Repo> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    const repo = await this.deps.resolveRepo(repoSelector, connectionId)
    assertWslMoveRepoWritable(store, repo)
    const moved = store.moveProjectToGroup(repo, groupId, order)
    if (!moved) {
      throw new Error('repo_not_found')
    }
    this.deps.notifyReposChanged()
    return moved
  }

  async createFolderWorkspace(
    input: RuntimeGroupFolderCreateInput,
    assertCurrent?: () => void
  ): Promise<FolderWorkspaceCreateResult> {
    // Every refusal below comes before the store write, so it proves nothing was created.
    const store = this.deps.getStore()
    if (!store?.createFolderWorkspace) {
      throw new FolderWorkspaceCreateRefusedError('runtime_unavailable')
    }
    if (input.projectGroupId === THREAD_HOME_REQUEST) {
      if (!isThreadHomeAllocation(input)) {
        throw new FolderWorkspaceCreateRefusedError('invalid_thread_home_request')
      }
      return ensureThreadHome(store, (projectGroupId) =>
        this.createFolderWorkspace({
          projectGroupId,
          name: 'Home',
          agentLaunchMode: 'structured',
          setupDecision: 'skip',
          creatorProvenance: input.creatorProvenance
        })
      )
    }
    const createFolder = store.createFolderWorkspace.bind(store)
    const { group, folderPath } = await prepareFolderCreateProjectGroup(store, input)
    const { terminalImageViewerSupported: _viewer, ...createInput } = input
    const { createFolderWorkspaceWithPluginHooks } =
      await import('../../plugins/hooks/workspace-create-plugin-hook')
    const workspace = await createFolderWorkspaceWithPluginHooks(
      { ...createInput, folderPath },
      (request) => {
        assertCurrent?.()
        if (input.expectedProjectGroupHostId) {
          resolveFolderCreateProjectGroup(store, input)
        }
        return createFolder({
          ...request,
          creatorProvenance: request.creatorProvenance ?? { kind: 'host' }
        })
      }
    )
    input.onWorkspaceCreated?.(`folder:${workspace.id}`)
    this.deps.notifyReposChanged()
    try {
      const startup = await this.deps.finishFolderCreation?.(input, group, workspace)
      return startup ?? { folderWorkspace: workspace }
    } catch (error) {
      console.warn('[hooks] group workspace startup failed:', error)
      return {
        folderWorkspace: workspace,
        warning: 'Setup or the agent could not start. Open the workspace and try again.'
      }
    }
  }

  async getFolderPathStatus(
    request: FolderWorkspacePathStatusRequest
  ): Promise<FolderWorkspacePathStatus> {
    const store = this.deps.getStore()
    if (!store) {
      throw new Error('runtime_unavailable')
    }
    return getFolderWorkspacePathStatus(store, request)
  }

  async updateFolderWorkspace(
    folderWorkspaceId: string,
    updates: FolderWorkspaceUpdates,
    options: FolderWorkspaceMutationOptions = {}
  ): Promise<FolderWorkspace | null> {
    const store = this.deps.getStore()
    if (!store?.updateFolderWorkspace) {
      throw new Error('runtime_unavailable')
    }
    assertUniqueIdWhenRequired(store, folderWorkspaceId, options)
    const existing = store.getFolderWorkspaces?.().find((entry) => entry.id === folderWorkspaceId)
    if (
      existing &&
      isLocalWslMoveRow(existing) &&
      shouldDropWslMoveProjectUpdate(store, { folderWorkspaceId }, updates)
    ) {
      return existing
    }
    if (typeof updates.folderPath === 'string' && updates.folderPath.trim().length > 0) {
      const workspace = store
        .getFolderWorkspaces?.()
        .find((entry) => entry.id === folderWorkspaceId)
      if (!workspace) {
        return null
      }
      const projectGroups = store.getProjectGroups()
      const status = await getFolderWorkspacePathStatusForPath({
        folderPath: updates.folderPath,
        projectGroupId: workspace.projectGroupId,
        connectionId:
          workspace.connectionId ??
          projectGroups.find((entry) => entry.id === workspace.projectGroupId)?.connectionId ??
          null,
        projectGroups,
        repos: store.getRepos()
      })
      assertFolderWorkspacePathUsable(status)
      // The path check awaited; a twin added meanwhile must not receive this update.
      assertUniqueIdWhenRequired(store, folderWorkspaceId, options)
    }
    const updated = store.updateFolderWorkspace(folderWorkspaceId, updates)
    if (updated) {
      this.deps.notifyReposChanged()
    }
    return updated
  }

  async deleteFolderWorkspace(
    folderWorkspaceId: string,
    options: FolderWorkspaceDeleteOptions = {}
  ): ReturnType<typeof deleteFolderWorkspaceRow> {
    return import('./folder-workspace-deletion').then(({ deleteFolderWorkspaceRow: removeRow }) =>
      removeRow(this.deps, folderWorkspaceId, options)
    )
  }
}
