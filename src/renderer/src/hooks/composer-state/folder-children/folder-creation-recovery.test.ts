import { afterEach, expect, test, vi } from 'vitest'
import { RuntimeConnectionChangedBeforeSendError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useAppStore } from '@/store/index'
import { createFolderWorkspaceCreateAction } from '@/store/folder-workspaces/folder-workspace-creation'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { makeProjectGroup } from '@/components/sidebar/workspace-creation/folder/folder-workspace-composer-submit-fixtures'
import { createGetKnownWorktreeById } from '@/store/slices/worktrees/session/worktree-slice-lookups'
import {
  createAssignWorktreeParent,
  createFetchWorktreeLineage
} from '@/store/slices/worktrees/metadata/worktree-lineage-actions'
import type {
  DirectSshWorktreeFetchOptions,
  WorktreeFetchOptions
} from '@/store/slices/worktrees/listing/worktree-fetch-options'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import { RUNTIME_PROTOCOL_VERSION } from '../../../../../shared/remote-runtime/protocol/protocol-version'
import type { WorkspaceLineage } from '../../../../../shared/worktree/lineage-types'
import type { FolderChildRequest, FolderChildResult } from './folder-child-draft'
import { reconcileFolderChild } from './folder-child-reconciliation'
import { createComposerFolderParent, folderCreateDefinitelyRefused } from './folder-composer-parent'

vi.mock('@/store/index', async () => {
  const { createStore } = await import('zustand/vanilla')
  return { useAppStore: createStore(() => ({})) }
})

const folder = makeFolderWorkspace({ id: 'folder-1', executionHostId: 'local' })
const parent = {
  projectGroupId: folder.projectGroupId,
  executionHostId: 'local',
  folderWorkspaceId: folder.id
} as const
const request: FolderChildRequest = {
  id: 'child-row',
  project: { repoId: 'repo-1', executionHostId: 'local' },
  projectName: 'Project',
  projectPath: '/fixture/repo',
  name: 'child',
  requestId: 'request-1'
}
const worktree = makeWorktree({
  id: 'repo-1::/fixture/child',
  repoId: 'repo-1',
  path: '/fixture/child',
  hostId: 'local',
  instanceId: 'instance-1',
  folderChildRequestId: 'request-1'
})
const exactLineage: WorkspaceLineage = {
  childWorkspaceKey: 'worktree:repo-1::/fixture/child',
  childInstanceId: 'instance-1',
  parentWorkspaceKey: 'folder:folder-1',
  parentInstanceId: 'folder-1',
  capture: { source: 'manual-action', confidence: 'explicit' },
  origin: 'manual',
  createdAt: 1
}
const movedLineage: WorkspaceLineage = {
  ...exactLineage,
  parentWorkspaceKey: 'folder:another-folder',
  parentInstanceId: 'another-folder'
}
const unattached: Extract<FolderChildResult, { kind: 'unattached' }> = {
  kind: 'unattached',
  request,
  worktree,
  warning: 'Setup failed',
  message: 'Folder link unconfirmed'
}

function seedCatalog(cached: WorkspaceLineage | undefined) {
  const { setState, getState } = useAppStore
  function fetchWorktrees(repoId: string, options: DirectSshWorktreeFetchOptions): Promise<never>
  function fetchWorktrees(repoId: string, options?: WorktreeFetchOptions): Promise<boolean>
  async function fetchWorktrees(repoId: string, options?: WorktreeFetchOptions): Promise<boolean> {
    if (
      repoId !== 'repo-1' ||
      options?.executionHostId !== 'local' ||
      !options.requireAuthoritative
    ) {
      return false
    }
    setState({ worktreesByRepo: { 'repo-1': [worktree] } })
    return true
  }
  setState({
    repos: [
      { id: 'repo-1', path: '/fixture/repo', displayName: 'Project', badgeColor: '', addedAt: 0 }
    ],
    projectGroups: [makeProjectGroup()],
    folderWorkspaces: [folder],
    worktreesByRepo: {},
    detectedWorktreesByRepo: {},
    worktreeLineageById: {},
    workspaceLineageByChildKey: cached ? { [cached.childWorkspaceKey]: cached } : {},
    crossStoreLineageByStoreKey: {},
    sortEpoch: 0,
    fetchWorktrees,
    getKnownWorktreeById: createGetKnownWorktreeById(setState, getState),
    fetchWorktreeLineage: createFetchWorktreeLineage(setState, getState),
    assignWorktreeParent: createAssignWorktreeParent(setState, getState)
  })
}

function ownerSnapshot(lineage?: WorkspaceLineage) {
  return {
    lineage: {},
    workspaceLineage: lineage ? { [lineage.childWorkspaceKey]: lineage } : {},
    crossStoreLineage: {}
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('an authoritative checkout with cached matching lineage still needs an answer from its owner', async () => {
  seedCatalog(exactLineage)
  let ownerLineage: WorkspaceLineage | undefined = movedLineage
  let mode: 'failed' | 'incomplete' | 'current' = 'failed'
  vi.stubGlobal('window', {
    api: {
      worktrees: {
        listLineage: async () => {
          if (mode === 'failed') {
            throw new Error('Lineage connection lost')
          }
          return mode === 'incomplete' ? { lineage: {} } : ownerSnapshot(ownerLineage)
        },
        updateLineage: async () => {
          ownerLineage = exactLineage
          return { lineage: null, workspaceLineage: ownerLineage }
        }
      }
    }
  })

  expect(await reconcileFolderChild(parent, request)).toMatchObject({ kind: 'uncertain' })
  expect(await reconcileFolderChild(parent, request, unattached)).toEqual(unattached)
  expect(ownerLineage).toEqual(movedLineage)

  mode = 'incomplete'
  expect(await reconcileFolderChild(parent, request, unattached)).toEqual(unattached)
  expect(ownerLineage).toEqual(movedLineage)

  mode = 'current'
  expect(await reconcileFolderChild(parent, request, unattached)).toMatchObject({
    kind: 'unattached'
  })
  expect(ownerLineage).toEqual(movedLineage)

  ownerLineage = exactLineage
  expect(await reconcileFolderChild(parent, request, unattached)).toEqual({
    kind: 'created',
    warning: 'Setup failed'
  })
})

test('repair only links the observed unattached instance and lets a concurrent move stand', async () => {
  seedCatalog(undefined)
  let ownerLineage: WorkspaceLineage | undefined
  let concurrentMove = true
  vi.stubGlobal('window', {
    api: {
      worktrees: {
        listLineage: async () => ownerSnapshot(ownerLineage),
        updateLineage: async ({
          ifParentWorkspace,
          ifWorktreeInstanceId
        }: Parameters<Window['api']['worktrees']['updateLineage']>[0]) => {
          if (concurrentMove) {
            ownerLineage = movedLineage
          }
          if (
            (ifParentWorkspace !== undefined &&
              ifParentWorkspace !== (ownerLineage?.parentWorkspaceKey ?? null)) ||
            (ifWorktreeInstanceId !== undefined && ifWorktreeInstanceId !== 'instance-1')
          ) {
            throw new Error('The workspace was moved since.')
          }
          ownerLineage = exactLineage
          return { lineage: null, workspaceLineage: ownerLineage }
        }
      }
    }
  })

  expect(await reconcileFolderChild(parent, request, unattached)).toEqual(unattached)
  expect(ownerLineage).toEqual(movedLineage)

  ownerLineage = undefined
  concurrentMove = false
  expect(await reconcileFolderChild(parent, request, unattached)).toEqual({
    kind: 'created',
    warning: 'Setup failed'
  })
  expect(ownerLineage).toEqual(exactLineage)
})

test.each([
  ['web pairing fence', new RuntimeConnectionChangedBeforeSendError('Pairing changed'), true],
  [
    'desktop pairing fence',
    { ok: false, error: { code: 'runtime_environment_changed', message: 'Pairing changed' } },
    true
  ],
  ['lost reply', new Error('Folder connection closed after send'), false]
] as const)(
  'Folder submit classifies a %s through the create action',
  async (scenario, reply, retry) => {
    vi.stubGlobal('window', {
      api: {
        runtimeEnvironments: {
          call: async ({ method }: { method: string }) => {
            if (method === 'status.get') {
              return { ok: true, result: { runtimeProtocolVersion: RUNTIME_PROTOCOL_VERSION } }
            }
            if (reply instanceof Error) {
              throw reply
            }
            return reply
          }
        }
      }
    })
    const create = createFolderWorkspaceCreateAction(useAppStore.setState, useAppStore.getState)
    const group = { ...makeProjectGroup(), executionHostId: `runtime:${scenario}` }
    const submit = createComposerFolderParent(
      create,
      { projectGroupId: group.id },
      group,
      scenario,
      1
    )
    await expect(submit).rejects.toSatisfy(
      (error: unknown) => folderCreateDefinitelyRefused(error) === retry
    )
  }
)
