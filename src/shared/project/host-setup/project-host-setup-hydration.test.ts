import { expect, it } from 'vitest'
import type { Repo } from '../../repository/repo-types'
import { resolveProjectHostSetupProjection } from './project-host-setup-hydration'
import { projectHostSetupProjectionFromRepos } from './project-host-setup-projection'

it('keeps same-ID host setups separate when one checkout registers its fork', () => {
  const local: Repo = {
    id: 'registration',
    path: '/projects/orca',
    displayName: 'orca',
    badgeColor: '#000000',
    addedAt: 1,
    upstream: { owner: 'stablyai', repo: 'orca' }
  }
  const paired: Repo = { ...local, executionHostId: 'runtime:paired-host' }
  const previous = projectHostSetupProjectionFromRepos([local, paired])
  const registered: Repo = {
    ...local,
    projectRemoteIdentity: {
      canonicalKey: 'github.com/thonra/orca',
      remoteName: 'origin',
      remoteUrl: 'git@github.com:thonra/orca.git'
    }
  }

  const result = resolveProjectHostSetupProjection(
    [registered, paired],
    previous.projects,
    previous.setups
  )

  expect(result.setups.map(({ id, hostId, projectId }) => ({ id, hostId, projectId }))).toEqual([
    { id: 'registration', hostId: 'local', projectId: 'github:thonra/orca' },
    { id: 'registration', hostId: 'runtime:paired-host', projectId: 'github:stablyai/orca' }
  ])
  expect(result.projects.map(({ id }) => id).sort()).toEqual([
    'github:stablyai/orca',
    'github:thonra/orca'
  ])
})
