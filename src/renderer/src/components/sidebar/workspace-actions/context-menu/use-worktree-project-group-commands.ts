import { useCallback } from 'react'
import { failProjectGroupCreate } from '../../worktree-list/rows/project-group-create-failure'
import type { useWorktreeContextMenuCommands } from './use-worktree-context-menu-commands'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  getWorktreeProjectGroupId,
  hasProjectGroup
} from '../../../../../../shared/project/groups/project-group-membership'

export function useWorktreeProjectGroupCommands(
  args: Pick<
    Parameters<typeof useWorktreeContextMenuCommands>[0],
    'repo' | 'worktree' | 'getState' | 'createProjectGroup' | 'moveProjectToGroup'
  >
) {
  const handleSubmitNewProjectGroup = useCallback(
    async (name: string) => {
      if (!args.repo) {
        return
      }
      const group = await args.createProjectGroup(name, getRepoExecutionHostId(args.repo))
      if (!group) {
        failProjectGroupCreate()
      }
      await (args.repo.kind !== 'folder' &&
      (args.repo.projectGroupId || args.repo.projectGroupMemberships?.length)
        ? args
            .getState()
            .updateProjectGroupMembership(args.repo, { kind: 'add', groupId: group.id })
        : args.moveProjectToGroup(args.repo, group.id))
    },
    [args]
  )
  const handleMoveProjectToGroup = useCallback(
    (groupId: string) => {
      const repo = args.repo
      if (!repo || hasProjectGroup(repo, groupId)) {
        return
      }
      const fromGroupId = getWorktreeProjectGroupId(repo, args.worktree.projectGroupScopeId)
      if (
        !repo.projectGroupMemberships?.length &&
        args.worktree.projectGroupScopeId === undefined
      ) {
        void args.moveProjectToGroup(repo, groupId)
      } else {
        void args
          .getState()
          .updateProjectGroupMembership(repo, { kind: 'move', fromGroupId, groupId })
      }
    },
    [args]
  )
  const handleRemoveProjectFromGroup = useCallback(() => {
    const repo = args.repo
    const groupId = getWorktreeProjectGroupId(repo ?? undefined, args.worktree.projectGroupScopeId)
    if (repo && groupId) {
      if (!repo.projectGroupMemberships?.length && repo.projectGroupId === groupId) {
        void args.moveProjectToGroup(repo, null)
      } else {
        void args.getState().updateProjectGroupMembership(repo, { kind: 'remove', groupId })
      }
    }
  }, [args])
  return { handleSubmitNewProjectGroup, handleMoveProjectToGroup, handleRemoveProjectFromGroup }
}
