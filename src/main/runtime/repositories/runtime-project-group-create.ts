import type { ProjectGroup } from '../../../shared/project/groups/project-group-types'
import type { RuntimeProjectGroupDependencies } from './runtime-project-group-contract'
import { runtimeVisibleProjectGroups } from '../workspaces/catalog/runtime-visible-catalog'
import { assertProjectGroupWorkingDirectoryUsable } from './project-group-working-directory'

export async function createRuntimeProjectGroup(
  deps: Pick<RuntimeProjectGroupDependencies, 'getStore' | 'notifyReposChanged'>,
  input: {
    name: string
    creationId?: string
    parentPath?: string | null
    defaultWorkingDirectory?: string | null
    connectionId?: string | null
    parentGroupId?: string | null
    createdFrom?: ProjectGroup['createdFrom']
  }
): Promise<ProjectGroup> {
  const store = deps.getStore()
  if (!store?.createProjectGroup) {
    throw new Error('runtime_unavailable')
  }
  let group =
    input.creationId && store.getProjectGroups?.().find((entry) => entry.id === input.creationId)
  if (!group) {
    const folderPath = input.defaultWorkingDirectory?.trim()
    if (folderPath) {
      await assertProjectGroupWorkingDirectoryUsable(store, folderPath, input.connectionId)
    }
    group = store.createProjectGroup({
      name: input.name,
      ...(input.creationId ? { creationId: input.creationId } : {}),
      parentPath: input.parentPath ?? null,
      defaultWorkingDirectory: input.defaultWorkingDirectory,
      connectionId: input.connectionId ?? null,
      parentGroupId: input.parentGroupId ?? null,
      createdFrom: input.createdFrom ?? 'manual'
    })
  }
  if (input.creationId) {
    const groupId = group.id
    if (!runtimeVisibleProjectGroups(store).some((entry) => entry.id === groupId)) {
      throw new Error('project_group_create_id_unavailable')
    }
    // Group Info is written by the desktop after this receipt.
    await store.flushPendingOrThrowAsync?.({ drainToStableGeneration: false })
  }
  deps.notifyReposChanged()
  return group
}
