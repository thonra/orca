// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { PendingWorkspaceEmojiShortcodes } from '@/lib/workspace/display/pending-workspace-emoji-shortcodes'
import { unansweredWindowApi } from '@/runtime/unanswered-window-api.test-fixture'
import { useAppStore } from '@/store'
import type { Repo } from '../../../../../shared/repository/repo-types'
import SmartWorkspaceNameField from '../SmartWorkspaceNameField'
import { NewWorkspaceComposerAgentSection } from './NewWorkspaceComposerAgentSection'
import { NewWorkspaceComposerProjectSection } from './NewWorkspaceComposerProjectSection'

const repo: Repo = { id: 'app', path: '/src/app', displayName: 'app', badgeColor: '', addedAt: 0 }
const nothing = () => {}

beforeEach(() => vi.stubGlobal('api', unansweredWindowApi()))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it.each([
  { unselected: true, field: 'No agent', chosen: false },
  { unselected: false, field: 'Blank Terminal', chosen: true }
])('marks Blank Terminal as chosen only when it was: $field', async (state) => {
  render(
    <TooltipProvider>
      <NewWorkspaceComposerAgentSection
        quickAgent={null}
        quickAgentIsUnselected={state.unselected}
        agentSurfaceRows={{
          model: {
            state: 'settled',
            rows: [{ kind: 'cli', agent: 'claude' }],
            detection: {
              detectedIds: ['claude'],
              isLoading: false,
              isRefreshing: false,
              detectionFailed: false,
              needsServerUpdate: false,
              refresh: async () => ['claude']
            }
          },
          selection: { cli: false, ready: true },
          onPick: nothing
        }}
        defaultTuiAgent={undefined}
        onSetDefaultAgent={nothing}
        onQuickAgentChange={nothing}
        detectedAgentIds={new Set(['claude'])}
        onOpenAgentSettings={nothing}
        createDisabled={false}
        onCreate={nothing}
        advancedOpen={false}
        onToggleAdvanced={nothing}
      />
    </TooltipProvider>
  )
  const trigger = screen.getByRole('button', { name: new RegExp(state.field) })
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const blank = await screen.findByRole('option', { name: 'Blank Terminal' })
  expect(blank.hasAttribute('data-current')).toBe(state.chosen)
})

it('names the folder workspace picker for the task source it chooses', () => {
  render(
    <TooltipProvider>
      <NewWorkspaceComposerProjectSection
        projectError={null}
        projectOptions={[
          {
            kind: 'project-group',
            id: 'project-group:design',
            projectGroupId: 'design',
            displayName: 'Design',
            badgeColor: '',
            detail: '/src/design',
            parentPath: '/src/design',
            connectionId: null
          }
        ]}
        selectedProjectId="project-group:design"
        folderTaskSource={{ eligibleRepos: [repo], repoId: '', onRepoChange: nothing }}
        onProjectChange={nothing}
        selectedRepoConnectionId={null}
        selectedRepoRequiresConnection={false}
        selectedRepoConnectInProgress={false}
        onConnectSelectedRepo={async () => {}}
        projectDescriptionId="project-description"
        onAddProject={nothing}
        focusNameInput={nothing}
        shouldShowRunTargetPicker={false}
        projectHostSetupOptions={[]}
        handleProjectHostSetupChange={nothing}
        ephemeralVmRecipes={[]}
        handleAddSshHost={nothing}
        handleAddRemoteServer={nothing}
        handleConnectRunTargetHost={async () => {}}
        handleSetLocation={nothing}
        sshStatusLabel=""
        connectButtonLabel=""
        selectedProjectName=""
      />
    </TooltipProvider>
  )
  const picker = screen.getByRole('combobox', { name: 'Task source' })
  expect(picker.getAttribute('placeholder')).toBe('Choose task source')
})

it('opens source suggestions on an opaque surface without an entrance animation', async () => {
  useAppStore.setState({ repos: [repo] })
  render(
    <TooltipProvider>
      <SmartWorkspaceNameField
        repos={[repo]}
        selectedRepo={repo}
        repoId={repo.id}
        onRepoChange={nothing}
        value=""
        onValueChange={nothing}
        pendingEmojiShortcodes={new PendingWorkspaceEmojiShortcodes()}
        onGitHubItemSelect={nothing}
        onGitLabItemSelect={nothing}
        onBranchSelect={nothing}
        onLinearIssueSelect={nothing}
        selectedSource={null}
        onClearSelectedSource={nothing}
        branchesEnabled
      />
    </TooltipProvider>
  )
  fireEvent.mouseDown(document.querySelector('[data-smart-name-mode="github"]')!)
  await vi.waitFor(() =>
    expect(document.querySelector('[data-workspace-source-suggestions]')).not.toBeNull()
  )
  const classes = document.querySelector('[data-workspace-source-suggestions]')!.className
  expect(classes).toContain('bg-popover')
  expect(classes).not.toMatch(/backdrop-blur|animate-in/)
})
