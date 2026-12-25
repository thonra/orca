// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { useComposerState } from '@/hooks/useComposerState'
import { unansweredWindowApi } from '@/runtime/unanswered-window-api.test-fixture'
import { createGlobalSettingsFixture } from '../../../../../shared/settings/global-settings-test-fixture'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Project, ProjectHostSetup } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'

const ORCA = 'github:acme/orca'

function repo(id: string, extra: Partial<Repo> = {}): Repo {
  return { id, path: `/src/${id}`, displayName: id, badgeColor: '', addedAt: 0, ...extra }
}

function setup(
  repoId: string,
  projectId: string,
  hostId: ExecutionHostId = 'local'
): ProjectHostSetup {
  return {
    id: `setup-${repoId}`,
    projectId,
    hostId,
    repoId,
    path: `/src/${repoId}`,
    displayName: repoId,
    setupMethod: 'imported-existing-folder',
    setupState: 'ready',
    createdAt: 0,
    updatedAt: 0
  }
}

function project(id: string, displayName: string, sourceRepoIds: string[]): Project {
  return { id, displayName, badgeColor: '', sourceRepoIds, createdAt: 0, updatedAt: 0 }
}

function openComposer() {
  return renderHook(() => useComposerState({ persistDraft: false, initialRepoId: 'docs' })).result
}

beforeEach(() => vi.stubGlobal('api', unansweredWindowApi()))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('picks the visible checkout when the preferred host only has a hidden one', async () => {
  useAppStore.setState({
    settings: createGlobalSettingsFixture(),
    repos: [
      repo('docs'),
      repo('orca-hidden', { hiddenAt: 1 }),
      repo('orca-box', { connectionId: 'box', executionHostId: 'ssh:box' })
    ],
    projects: [
      project('docs', 'docs', ['docs']),
      project(ORCA, 'orca', ['orca-hidden', 'orca-box'])
    ],
    projectHostSetups: [
      setup('docs', 'docs'),
      setup('orca-hidden', ORCA),
      setup('orca-box', ORCA, 'ssh:box')
    ],
    sshTargetLabels: new Map([['box', 'Box']]),
    sshConnectionStates: new Map([
      ['box', { targetId: 'box', status: 'connected', error: null, reconnectAttempt: 0 }]
    ])
  })
  const composer = openComposer()

  await act(async () => composer.current.cardProps.onProjectChange(ORCA))

  expect(composer.current.cardProps.repoId).toBe('orca-box')
})

it('groups projects with the viewer’s own grouping settings, as the sidebar does', () => {
  useAppStore.setState({
    settings: createGlobalSettingsFixture({ projectGroupingMode: 'repository' }),
    repos: [repo('docs'), repo('orca-one'), repo('orca-two')],
    projects: [project('docs', 'docs', ['docs']), project(ORCA, 'orca', ['orca-one', 'orca-two'])],
    projectHostSetups: [setup('docs', 'docs'), setup('orca-one', ORCA), setup('orca-two', ORCA)]
  })

  const options = openComposer().current.cardProps.projectOptions
  expect(options?.map((option) => option.displayName)).toEqual(['docs', 'orca'])
})
