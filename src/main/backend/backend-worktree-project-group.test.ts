import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../shared/orca-profiles/constants'
import {
  getWorktreeProjectGroupId,
  getWorktreeProjectGroupScope
} from '../../shared/project/groups/project-group-membership'
import { createProjectGroup } from '../../shared/project/groups/project-groups'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { CreateWorktreeArgs, CreateWorktreeResult } from '../../shared/worktree/create-types'
import type { DetectedWorktreeListResult } from '../../shared/worktree/types'
import {
  closeTestStores,
  createStore,
  makeRepo,
  testState,
  writeDataFile
} from '../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { installRealWorkerThreadChildProcesses } from '../worker-thread-child-process/worker-thread-child-process-real.test-fixtures'
import { registerBackendCatalogIpcHandlers } from './backend-catalog-ipc-registration'
import { createBackendCoreIpcHost } from './backend-core-ipc-host'

const execFileAsync = promisify(execFile)
installRealWorkerThreadChildProcesses()

const client = createProjectGroup({
  name: 'Client',
  createdFrom: 'manual',
  defaultWorkingDirectory: tmpdir(),
  tabOrder: 0
})
const internal = createProjectGroup({ name: 'Internal', createdFrom: 'manual', tabOrder: 1 })

let closeOrca: (() => Promise<void>) | undefined

/** Orca's backend over the saved profile: the store, runtime and IPC handlers a window calls. */
function openOrca() {
  const store = createStore()
  const runtime = new OrcaRuntimeService(store)
  runtime.noteWindowLayoutSubscriptionOpened('main')
  const host = createBackendCoreIpcHost({ sendToRenderer: () => {} })
  const disposeCatalog = registerBackendCatalogIpcHandlers({
    store,
    runtime,
    registrar: host.registrar,
    userDataPath: testState.dir,
    hostSend: async () => {}
  })
  closeOrca = async () => {
    await disposeCatalog()
    host.dispose()
    await store.flushPendingOrThrowAsync()
    await closeTestStores()
  }
  const invoke = (channel: 'worktrees:create' | 'worktrees:listDetected', args: unknown) =>
    host.invoke({ channel, senderId: 1, args: [args] }, new AbortController().signal)
  return {
    store,
    create: async (args: CreateWorktreeArgs) =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the create handler resolves this result.
      (await invoke('worktrees:create', args)) as CreateWorktreeResult,
    list: async () =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a repo-only request resolves this result.
      ((await invoke('worktrees:listDetected', { repoId: 'widget' })) as DetectedWorktreeListResult)
        .worktrees
  }
}

beforeEach(async () => {
  testState.dir = await realpath(await mkdtemp(join(tmpdir(), 'orca-create-in-group-')))
  const repoPath = join(testState.dir, 'widget')
  await mkdir(repoPath)
  const git = (...args: string[]) => execFileAsync('git', args, { cwd: repoPath })
  await git('init', '-q', '-b', 'main')
  await git('config', 'user.email', 'widget@example.invalid')
  await git('config', 'user.name', 'Widget')
  await writeFile(join(repoPath, 'seed.txt'), 'seed\n')
  await git('add', '-A')
  await git('commit', '-qm', 'seed')
  const state = getDefaultPersistedState(testState.dir)
  writeDataFile({
    ...state,
    settings: { ...state.settings, workspaceDir: join(testState.dir, 'workspaces') },
    repos: [makeRepo({ id: 'widget', path: repoPath, kind: 'git', projectGroupId: client.id })],
    projectGroups: [client, internal]
  })
})

afterEach(async () => {
  await closeOrca?.()
  closeOrca = undefined
  await rm(testState.dir, { recursive: true, force: true })
})

it('keeps a new workspace in the project group it was created from across a restart', async () => {
  let orca = openOrca()
  const repo = orca.store.updateProjectGroupMembership(orca.store.getRepo('widget')!, {
    kind: 'add',
    groupId: internal.id
  })!
  const created = new Map<string, string>()
  for (const [name, groupId] of [
    ['from-client', client.id],
    ['from-internal', internal.id],
    ['from-no-group', null]
  ] as const) {
    const { worktree } = await orca.create({
      repoId: 'widget',
      name,
      projectGroupScopeId: getWorktreeProjectGroupScope(repo, groupId)
    })
    expect(getWorktreeProjectGroupId(repo, worktree.projectGroupScopeId)).toBe(groupId)
    created.set(worktree.id, name)
  }

  await closeOrca!()
  orca = openOrca()
  const reloaded = orca.store.getRepo('widget')
  const groups = (await orca.list()).flatMap(({ id, projectGroupScopeId }) => {
    const name = created.get(id)
    return name ? [[name, getWorktreeProjectGroupId(reloaded, projectGroupScopeId)]] : []
  })
  expect(Object.fromEntries(groups)).toEqual({
    'from-client': client.id,
    'from-internal': internal.id,
    'from-no-group': null
  })
})

it('keeps the request a Folder child was created by, so an interrupted create finds it again', async () => {
  let orca = openOrca()
  const repo = orca.store.getRepo('widget')!
  const folder = orca.store.createFolderWorkspace({ projectGroupId: client.id, name: 'Release' })
  const requestId = '2f94c934-f9dc-4921-adcf-bd3828b00873'
  const { worktree } = await orca.create({
    repoId: repo.id,
    name: 'folder-child',
    repoExecutionHostId: 'local',
    parentWorkspace: folderWorkspaceKey(folder.id),
    requiredFolderParent: {
      folderWorkspaceId: folder.id,
      projectGroupId: client.id,
      repoPath: repo.path,
      requestId
    }
  })
  expect(worktree.folderChildRequestId).toBe(requestId)

  await closeOrca!()
  orca = openOrca()
  expect((await orca.list()).find(({ id }) => id === worktree.id)?.folderChildRequestId).toBe(
    requestId
  )
})
