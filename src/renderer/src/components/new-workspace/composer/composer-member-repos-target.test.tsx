// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { ProjectMember } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { getComposerMemberDraft } from '../branch-selection/composer-member-base-branches-draft'
import NewWorkspaceComposerCard from './NewWorkspaceComposerCard'
import type { NewWorkspaceComposerCardProps } from './new-workspace-composer-card-props'

vi.mock('./NewWorkspaceComposerProjectSection', () => ({
  NewWorkspaceComposerProjectSection: () => null
}))
vi.mock('./NewWorkspaceComposerNameSection', () => ({
  NewWorkspaceComposerNameSection: () => null
}))
vi.mock('./NewWorkspaceComposerAgentSection', () => ({
  NewWorkspaceComposerAgentSection: () => null
}))
vi.mock('./NewWorkspaceComposerFooter', () => ({ NewWorkspaceComposerFooter: () => null }))

const repo: Repo = { id: 'app', path: '/src/app', displayName: 'app', badgeColor: '', addedAt: 0 }
const member = (id: string): ProjectMember => ({
  id,
  kind: 'git',
  displayName: id,
  sourcePath: `/src/${id}`
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function card(target: Partial<NewWorkspaceComposerCardProps>): React.JSX.Element {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The sections reading the other props are mocked.
  const props = {
    eligibleRepos: [repo],
    repoId: repo.id,
    selectedProjectId: 'project',
    selectedRepoIsGit: true,
    setupConfig: null,
    note: '',
    sparsePresets: [],
    selectedRepoExecutionHostId: 'local',
    ...target
  } as NewWorkspaceComposerCardProps
  return (
    <TooltipProvider>
      <NewWorkspaceComposerCard {...props} />
    </TooltipProvider>
  )
}

// A VM or another host creates every repo, so a subset picked for this computer must not follow (#67724).
it.each<Partial<NewWorkspaceComposerCardProps>>([
  { selectedEphemeralVmRecipeId: 'vm' },
  { selectedRepoExecutionHostId: 'ssh:gpu-vm' }
])('forgets the repos picked for one run target when it changes to %j', (target) => {
  useAppStore.setState({
    repos: [repo],
    projects: [
      {
        id: 'project',
        displayName: 'Project',
        badgeColor: '',
        sourceRepoIds: [repo.id],
        members: [member('app'), member('docs')],
        createdAt: 0,
        updatedAt: 0
      }
    ]
  })
  const view = render(card({}))
  fireEvent.click(screen.getByRole('button', { name: /Repos/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include docs' }))
  expect(getComposerMemberDraft('project').selectedGitMemberIds).toEqual(['app'])

  view.rerender(card(target))
  expect(getComposerMemberDraft('project').selectedGitMemberIds).toBeUndefined()
})
