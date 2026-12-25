import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  folderWorkspaceKey,
  worktreeWorkspaceKey
} from '../../../shared/workspace/identity/workspace-scope'
import { closeTestStores, createStore, makeRepo, testState } from '../persistence-test-harness'

const upstream = 'github:stablyai/orca'
const fork = 'github:thonra/orca'
const origin = {
  canonicalKey: 'github.com/thonra/orca',
  remoteName: 'origin',
  remoteUrl: 'git@github.com:thonra/orca.git'
}
const bareRemoteSetup = {
  hostId: 'ssh:fixture-other' as const,
  path: '/srv/upstream-orca',
  setupId: 'upstream-prepared'
}

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-project-registration-'))
})

afterEach(async () => {
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

it('moves only the registered checkout across projects, including on clear and profile reload', async () => {
  let store = createStore()
  const repo = makeRepo({
    path: join(testState.dir, 'orca'),
    upstream: { owner: 'stablyai', repo: 'orca' }
  })
  store.addRepo(repo)
  const group = store.createProjectGroup({
    name: 'Delivery',
    parentPath: testState.dir,
    createdFrom: 'manual'
  })
  const grouped = store.updateProjectGroupMembership(repo, { kind: 'add', groupId: group.id })
  const folder = store.createFolderWorkspace({
    projectGroupId: group.id,
    folderPath: testState.dir
  })
  const lineage = store.setWorkspaceLineage({
    childWorkspaceKey: worktreeWorkspaceKey(`r1::${join(testState.dir, 'child')}`),
    childInstanceId: 'child-instance',
    parentWorkspaceKey: folderWorkspaceKey(folder.id),
    parentInstanceId: folder.id,
    origin: 'cli',
    capture: { source: 'env-workspace', confidence: 'inferred' },
    createdAt: 1
  })
  const original = store.createProjectHostSetup({ ...bareRemoteSetup, projectId: upstream })!

  store.updateRepo(repo, { projectRemoteIdentity: origin })
  expect(store.getProjectHostSetups()).toContainEqual(original.setup)
  expect(store.getProjects().find(({ id }) => id === upstream)).toEqual({
    ...original.project,
    sourceRepoIds: []
  })
  await store.flushPendingOrThrowAsync()
  await closeTestStores()

  store = createStore()
  expect(store.getProjectHostSetups()).toContainEqual(original.setup)
  expect(store.getProjectHostSetups()).toContainEqual(
    expect.objectContaining({
      id: 'r1',
      repoId: 'r1',
      hostId: 'local',
      projectId: fork
    })
  )
  const forkSetup = store.createProjectHostSetup({
    projectId: fork,
    hostId: 'ssh:fixture-fork',
    path: '/srv/fork-orca'
  })!.setup
  store.updateRepo(repo, { projectRemoteIdentity: null })
  expect(store.getProjectHostSetups()).toContainEqual(original.setup)
  expect(store.getProjects().find(({ id }) => id === fork)?.sourceRepoIds).toEqual([])
  expect(store.getProjects().find(({ id }) => id === upstream)?.sourceRepoIds).toEqual(['r1'])

  store.updateRepo(repo, { projectRemoteIdentity: origin })
  await store.flushPendingOrThrowAsync()
  await closeTestStores()

  store = createStore()
  expect(store.getProjectHostSetups()).toEqual(expect.arrayContaining([original.setup, forkSetup]))
  expect(store.getProjects().find(({ id }) => id === upstream)?.sourceRepoIds).toEqual([])
  expect(store.getProjects().find(({ id }) => id === fork)?.sourceRepoIds).toEqual(['r1'])
  expect(store.getRepoForHost('r1', 'local')).toMatchObject({
    projectGroupMemberships: grouped?.projectGroupMemberships,
    upstream: { owner: 'stablyai', repo: 'orca' }
  })
  expect(store.getWorkspaceLineage(lineage.childWorkspaceKey)).toEqual(lineage)
})

it('carries an independent setup through ordinary identity discovery', () => {
  const store = createStore()
  const repo = makeRepo({ path: join(testState.dir, 'orca') })
  store.addRepo(repo)
  const setup = store.createProjectHostSetup({ ...bareRemoteSetup, projectId: 'repo:r1' })!.setup
  store.updateRepo(repo, { upstream: { owner: 'stablyai', repo: 'orca' } })
  expect(store.getProjectHostSetups()).toContainEqual({ ...setup, projectId: upstream })
  expect(store.getProjects().map(({ id }) => id)).toEqual([upstream])
})
