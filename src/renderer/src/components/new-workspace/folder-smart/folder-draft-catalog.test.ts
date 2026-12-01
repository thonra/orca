import { expect, it } from 'vitest'
import { folderDraftCatalog, resolveFolderDraftChildren } from './folder-draft-catalog'

it('keeps qualified repository identity through alias resolution and refuses a stale host', () => {
  const east = { repoId: 'repository-east', executionHostId: 'local', displayName: 'App' } as const
  const west = { repoId: 'repository-west', executionHostId: 'local', displayName: 'App' } as const
  const jobs = { repoId: 'repository-jobs', executionHostId: 'local', displayName: 'Jobs' } as const
  const shown = folderDraftCatalog([east, west, jobs])

  expect(
    resolveFolderDraftChildren(
      [
        { repository: 'App' },
        { repository: 'App (2)', displayName: 'Migration' },
        { repository: 'App (2)', displayName: 'Migration' },
        { repository: 'Jobs' },
        { repository: 'Missing' }
      ],
      shown,
      [east, west, { ...jobs, executionHostId: 'runtime:replacement' }]
    )
  ).toEqual({
    children: [{ repoId: 'repository-west', executionHostId: 'local', displayName: 'Migration' }],
    problems: [
      { repository: 'App', reason: 'ambiguous' },
      { repository: 'Jobs', reason: 'unavailable' },
      { repository: 'Missing', reason: 'unavailable' }
    ]
  })
})
