import { expect, test } from 'vitest'
import type { FolderWorkspace } from '../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../shared/repository/repo-types'
import type { WorktreeLineageResolution } from '../../runtime/workspaces/lineage/runtime-worktree-lineage-resolution'
import { guardFolderParentForRuntimeCreate } from './required-folder-parent'

test('a Folder child cannot follow a parent replacement to another execution host', () => {
  const group: ProjectGroup = {
    id: 'group',
    name: 'Example',
    parentPath: null,
    defaultWorkingDirectory: '/fixtures',
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 0,
    updatedAt: 0
  }
  const folder: FolderWorkspace = {
    id: 'parent',
    projectGroupId: group.id,
    name: 'Release',
    folderPath: '/fixtures',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    createdAt: 0,
    updatedAt: 0
  }
  const repo: Repo = {
    id: 'repo',
    path: '/fixtures/repo',
    displayName: 'repo',
    badgeColor: '',
    addedAt: 0
  }
  let current = folder
  const store = { getProjectGroups: () => [group], getFolderWorkspaces: () => [current] }
  const request = {
    requiredFolderParent: {
      projectGroupId: group.id,
      folderWorkspaceId: folder.id,
      repoPath: repo.path,
      requestId: '2f94c934-f9dc-4921-adcf-bd3828b00873'
    },
    lineage: { parentWorkspace: 'folder:parent' }
  }
  const record = guardFolderParentForRuntimeCreate(store, repo, request)
  const lineage: WorktreeLineageResolution = {
    kind: 'lineage',
    parent: {
      type: 'folder',
      workspaceKey: 'folder:parent',
      folderWorkspace: folder,
      instanceId: null
    },
    origin: 'manual',
    capture: { source: 'manual-action', confidence: 'explicit' }
  }
  expect(record(lineage)).toEqual(lineage)

  current = { ...folder, connectionId: 'wrong-host' }
  expect(record(lineage)).toEqual({ kind: 'none', warnings: [] })
  expect(() => guardFolderParentForRuntimeCreate(store, repo, request)).toThrow(
    'folder_child_create_refused'
  )
})
