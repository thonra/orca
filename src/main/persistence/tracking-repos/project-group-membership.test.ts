import { hostWorktreeTargetForRepo } from '../host-qualified-worktree-meta'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../../shared/orca-profiles/constants'
import { getWorktreeProjectGroupId } from '../../../shared/project/groups/project-group-membership'
import { createProjectGroup } from '../../../shared/project/groups/project-groups'
import { closeTestStores, createStore, testState, writeDataFile } from '../persistence-test-harness'

it('keeps legacy and explicitly scoped worktrees through membership changes and profile reloads', async () => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-project-memberships-'))
  try {
    const alpha = createProjectGroup({ name: 'Alpha', createdFrom: 'manual', tabOrder: 0 })
    const beta = createProjectGroup({ name: 'Beta', createdFrom: 'manual', tabOrder: 1 })
    const gamma = createProjectGroup({ name: 'Gamma', createdFrom: 'manual', tabOrder: 2 })
    const repo = {
      id: 'widget',
      path: join(testState.dir, 'widget'),
      displayName: 'Widget',
      badgeColor: '#33cc66',
      addedAt: 1,
      connectionId: null,
      projectGroupId: alpha.id,
      projectGroupOrder: 7
    }
    const legacyId = `widget::${repo.path}`
    const betaId = `widget::${join(testState.dir, 'beta-checkout')}`
    writeDataFile({
      ...getDefaultPersistedState(testState.dir),
      repos: [repo],
      projectGroups: [alpha, beta, gamma]
    })
    let store = createStore()
    store.setWorktreeMeta(hostWorktreeTargetForRepo(legacyId, repo), { comment: 'Legacy metadata' })
    const joined = store.updateProjectGroupMembership(repo, { kind: 'add', groupId: beta.id })
    const scopeId = joined?.projectGroupMemberships?.[0]?.scopeId
    expect(scopeId).toBeTruthy()
    store.setWorktreeMeta(hostWorktreeTargetForRepo(betaId, repo), {
      projectGroupScopeId: scopeId,
      comment: 'Scoped metadata'
    })
    await store.flushPendingOrThrowAsync()
    await closeTestStores()

    store = createStore()
    const loadedRepo = store.getRepo(repo.id)
    const legacyMeta = store.getWorktreeMeta(legacyId)
    const scopedMeta = store.getWorktreeMeta(betaId)
    expect(loadedRepo).toMatchObject({ projectGroupId: alpha.id, projectGroupOrder: 7 })
    expect(getWorktreeProjectGroupId(loadedRepo, legacyMeta?.projectGroupScopeId)).toBe(alpha.id)
    expect(getWorktreeProjectGroupId(loadedRepo, scopedMeta?.projectGroupScopeId)).toBe(beta.id)

    const moved = store.updateProjectGroupMembership(repo, {
      kind: 'move',
      fromGroupId: beta.id,
      groupId: gamma.id
    })
    expect(getWorktreeProjectGroupId(moved ?? undefined, scopedMeta?.projectGroupScopeId)).toBe(
      gamma.id
    )
    store.deleteProjectGroup(gamma.id)
    const rejoined = store.updateProjectGroupMembership(repo, { kind: 'add', groupId: beta.id })
    expect(
      getWorktreeProjectGroupId(rejoined ?? undefined, scopedMeta?.projectGroupScopeId)
    ).toBeNull()
    await store.flushPendingOrThrowAsync()
    await closeTestStores()

    store = createStore()
    const finalRepo = store.getRepo(repo.id)
    expect(finalRepo?.path).toBe(repo.path)
    expect(
      getWorktreeProjectGroupId(finalRepo, store.getWorktreeMeta(legacyId)?.projectGroupScopeId)
    ).toBe(alpha.id)
    expect(store.getWorktreeMeta(betaId)?.comment).toBe('Scoped metadata')
    expect(
      getWorktreeProjectGroupId(finalRepo, store.getWorktreeMeta(betaId)?.projectGroupScopeId)
    ).toBeNull()
  } finally {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  }
})
