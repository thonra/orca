import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { projectRemovalTargets } from '../../workspace-actions/deletion/removal-unsaved-files'
import { confirmUnsavedDiscard } from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import { translate } from '@/i18n/i18n'
import { selectProjectGroupRemovalTargets } from '@/store/project-groups/project-group-removal-targets'
import { getProjectGroupDefaultWorkingDirectory } from '../../../../../../shared/project/groups/project-groups'
import { getProjectGroupIds } from '../../../../../../shared/project/groups/project-group-membership'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { errorMessage } from '../../../../../../shared/errors/error-message'
import { failProjectGroupCreate } from './project-group-create-failure'
import { refreshFolderProjectGroup } from './project-group-folder-refresh'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { runWithFinally } from '@/lib/run-with-finally'
import { appStoreActions } from '@/store/actions'

export type ProjectGroupNameDialogState =
  | { type: 'create-from-repo'; repo: Repo }
  | { type: 'edit'; group: ProjectGroup; focusWorkingDirectory: boolean }

export type ProjectGroupDeleteDialogState = {
  groupId: string
  groupName: string
  removeContainedProjects: boolean
  hostId?: ExecutionHostId
}

export type ProjectGroupDialogs = ReturnType<typeof useProjectGroupDialogs>

function reportProjectGroupDeleteFailures(result: {
  status: string
  failedProjectRemovals: readonly unknown[]
  requestedProjectIds: readonly unknown[]
}): void {
  // Why: a missing group is already the desired end state, so only a real delete failure warrants a toast.
  if (result.status === 'group-delete-failed') {
    toast.error(
      translate('auto.components.sidebar.WorktreeList.groupDeleteFailed', 'Failed to delete group'),
      {
        description: translate(
          'auto.components.sidebar.WorktreeList.groupDeleteFailedDesc',
          'Something went wrong while deleting the group. No projects were removed.'
        )
      }
    )
    return
  }
  if (result.status === 'deleted-group' && result.failedProjectRemovals.length > 0) {
    const requestedCount = result.requestedProjectIds.length
    toast.error(
      translate(
        'auto.components.sidebar.WorktreeList.b667b59632',
        'Some projects could not be removed from Orca'
      ),
      {
        description: translate(
          'auto.components.sidebar.WorktreeList.groupProjectsRemained',
          '{{remaining}} of {{count}} contained projects remained after deleting the group.',
          {
            remaining: result.failedProjectRemovals.length,
            count: requestedCount,
            defaultValue_one:
              '{{remaining}} of {{count}} contained project remained after deleting the group.'
          }
        )
      }
    )
  }
}

export function useProjectGroupDialogs(args: {
  repos: readonly Repo[]
  repoMap: Map<string, Repo>
  projectGroups: readonly ProjectGroup[]
}) {
  const { repos, repoMap, projectGroups } = args
  const updateMembership = appStoreActions.updateProjectGroupMembership
  const moveProjectToGroup = appStoreActions.moveProjectToGroup
  const createProjectGroup = appStoreActions.createProjectGroup
  const updateProjectGroup = appStoreActions.updateProjectGroup
  const deleteProjectGroupWithContainedProjects =
    appStoreActions.deleteProjectGroupWithContainedProjects
  const refreshingGroupIds = useRef(new Set<string>())
  const [nameDialog, setNameDialog] = useState<ProjectGroupNameDialogState | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<ProjectGroupDeleteDialogState | null>(null)

  const handleCreateGroupFromRepo = useCallback((repo: Repo) => {
    setNameDialog({ type: 'create-from-repo', repo })
  }, [])

  const handleAddProjectToGroup = useCallback(
    (repo: Repo, groupId: string) => {
      void updateMembership(repo, { kind: 'add', groupId })
    },
    [updateMembership]
  )

  const handleMoveProjectToGroup = useCallback(
    (repo: Repo, fromGroupId: string | null, groupId: string) => {
      if (!fromGroupId && !repo.projectGroupMemberships?.length) {
        void moveProjectToGroup(repo, groupId)
      } else {
        void updateMembership(repo, { kind: 'move', fromGroupId, groupId })
      }
    },
    [moveProjectToGroup, updateMembership]
  )

  const handleRemoveProjectFromGroup = useCallback(
    (repo: Repo, groupId: string) => {
      if (!repo.projectGroupMemberships?.length && repo.projectGroupId === groupId) {
        void moveProjectToGroup(repo, null)
      } else {
        void updateMembership(repo, { kind: 'remove', groupId })
      }
    },
    [moveProjectToGroup, updateMembership]
  )

  const handleRefreshProjectGroup = useCallback(
    async (group: ProjectGroup): Promise<void> => {
      if (refreshingGroupIds.current.has(group.id)) {
        return
      }
      refreshingGroupIds.current.add(group.id)
      // Why: scans of large folders can take seconds; show progress so repeat clicks aren't silently ignored.
      const loadingToastId = toast.loading(
        translate(
          'auto.components.sidebar.WorktreeList.projectGroupRefreshing',
          'Refreshing {{group}}…',
          { group: group.name }
        )
      )
      await runWithFinally(
        async () => {
          try {
            await refreshFolderProjectGroup(group, {
              getRepos: () => useAppStore.getState().repos,
              getProjectGroups: () => useAppStore.getState().projectGroups,
              scanNestedRepos: useAppStore.getState().scanNestedRepos,
              importNestedRepos: useAppStore.getState().importNestedRepos,
              moveProjectToGroup
            })
          } catch (error) {
            console.error('Failed to refresh project group:', error)
            toast.error(
              translate(
                'auto.components.sidebar.WorktreeList.projectGroupRefreshScanFailed',
                'Could not scan this project group'
              ),
              { description: errorMessage(error) }
            )
          }
        },
        () => {
          toast.dismiss(loadingToastId)
          refreshingGroupIds.current.delete(group.id)
        }
      )
    },
    [moveProjectToGroup]
  )

  const handleEditProjectGroup = useCallback(
    (group: ProjectGroup, focusWorkingDirectory = false) => {
      setNameDialog({ type: 'edit', group, focusWorkingDirectory })
    },
    []
  )

  const handleSubmitProjectGroupName = useCallback(
    async (name: string, defaultWorkingDirectory: string | null) => {
      if (!nameDialog) {
        return
      }
      if (nameDialog.type === 'create-from-repo') {
        const group = await createProjectGroup(name, getRepoExecutionHostId(nameDialog.repo))
        if (!group) {
          failProjectGroupCreate()
        }
        await (getProjectGroupIds(nameDialog.repo).length > 0 && nameDialog.repo.kind !== 'folder'
          ? updateMembership(nameDialog.repo, { kind: 'add', groupId: group.id })
          : moveProjectToGroup(nameDialog.repo, group.id))
        return
      }
      const { group } = nameDialog
      const updates = {
        ...(name !== group.name ? { name } : {}),
        ...(defaultWorkingDirectory !== getProjectGroupDefaultWorkingDirectory(group)
          ? { defaultWorkingDirectory }
          : {})
      }
      if (Object.keys(updates).length === 0) {
        return
      }
      const updated = await updateProjectGroup(group.id, updates, {
        hostId: getRepoExecutionHostId(group),
        throwOnError: true
      })
      if (!updated) {
        throw new Error('project_group_save_unconfirmed')
      }
    },
    [createProjectGroup, moveProjectToGroup, nameDialog, updateMembership, updateProjectGroup]
  )

  const deleteTargets = useMemo(() => {
    if (!deleteDialog) {
      return null
    }
    return selectProjectGroupRemovalTargets(
      projectGroups,
      repos,
      deleteDialog.groupId,
      deleteDialog.hostId
    )
  }, [deleteDialog, projectGroups, repos])
  const deleteProjectCount = deleteTargets?.projectIds.length ?? 0
  const deleteProjectNames = useMemo(
    () =>
      (deleteTargets?.projectIds ?? []).map(
        (projectId) => repoMap.get(projectId)?.displayName ?? projectId
      ),
    [deleteTargets, repoMap]
  )
  const removeContainedProjects =
    deleteProjectCount > 0 && deleteDialog?.removeContainedProjects === true
  const worktreesByRepo = useAppStore((s) => selectWorktreesByRepo(s))
  const detectedWorktreesByRepo = useAppStore((s) => selectDetectedWorktreesByRepo(s))
  const deleteUnsavedTargets = useMemo(
    () =>
      removeContainedProjects && deleteTargets
        ? projectRemovalTargets(
            { worktreesByRepo, detectedWorktreesByRepo },
            deleteTargets.projects.map((project) => ({
              repoId: project.id,
              hostId: project.hostId
            }))
          )
        : [],
    [deleteTargets, detectedWorktreesByRepo, removeContainedProjects, worktreesByRepo]
  )

  const handleDeleteProjectGroup = useCallback(
    (groupId: string, groupName: string, hostId?: ExecutionHostId) => {
      setDeleteDialog({ groupId, groupName, removeContainedProjects: false, hostId })
    },
    []
  )

  const handleConfirmDeleteProjectGroup = useCallback(async () => {
    if (!deleteDialog) {
      return
    }
    const confirmedDiscards = confirmUnsavedDiscard(useAppStore.getState, deleteUnsavedTargets)
    await runWithFinally(
      async () => {
        reportProjectGroupDeleteFailures(
          await deleteProjectGroupWithContainedProjects(deleteDialog.groupId, {
            removeContainedProjects,
            hostId: deleteDialog.hostId,
            confirmedDiscards
          })
        )
      },
      // Why: deleting contained projects can unmount this dialog before its close handler runs, so the parent owns cleanup.
      () => setDeleteDialog(null)
    )
  }, [
    deleteProjectGroupWithContainedProjects,
    removeContainedProjects,
    deleteDialog,
    deleteUnsavedTargets
  ])

  return {
    nameDialog,
    setNameDialog,
    deleteDialog,
    setDeleteDialog,
    deleteProjectCount,
    deleteProjectNames,
    removeContainedProjects,
    deleteUnsavedTargets,
    handleCreateGroupFromRepo,
    handleAddProjectToGroup,
    handleMoveProjectToGroup,
    handleRemoveProjectFromGroup,
    handleRefreshProjectGroup,
    handleEditProjectGroup,
    handleSubmitProjectGroupName,
    handleDeleteProjectGroup,
    handleConfirmDeleteProjectGroup
  }
}
