// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type * as MenuRows from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import { useAppStore } from '@/store'

const host = vi.hoisted(() => ({
  capabilities: new Array<string>(),
  online: true,
  projectOptions: new Array<{ kind: string; id: string }>()
}))

vi.mock('@/components/agent/launch-menu/use-new-tab-agent-menu-rows', async (original) => ({
  ...(await original<typeof MenuRows>()),
  useAgentMenuObservation: () => ({
    model: { state: 'settled', pickerContext: { executionHostId: 'runtime:server' } },
    hostCapabilities: host.capabilities,
    hostOnline: host.online,
    preferences: {},
    contextKey: 'server',
    selectionFor: () => ({ ready: true })
  })
}))
vi.mock('@/hooks/useComposerState', () => ({
  useComposerState: () => ({
    cardProps: {
      detectedAgentIds: new Set(['claude']),
      projectOptions: host.projectOptions,
      selectedProjectId: 'target',
      selectedRepoIsGit: true,
      name: '',
      note: '',
      smartNameSelection: null
    },
    composerRef: { current: null },
    nameInputRef: { current: null }
  })
}))
vi.mock('./NewWorkspaceComposerCard', () => ({
  default: ({ agentSetupDisabled }: { agentSetupDisabled: boolean }) => (
    <button type="button" disabled={agentSetupDisabled}>
      Agent setup
    </button>
  )
}))

const { default: NewWorkspaceComposerModal } = await import('./NewWorkspaceComposerModal')

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it.each([
  { target: 'worktree', capability: 'worktree.create-agent-options.v1' },
  { target: 'project-group', capability: 'projectGroup.folder-setup.v1' }
])(
  'offers full agent setup for a $target on a paired server that supports it',
  ({ target, capability }) => {
    host.projectOptions = target === 'project-group' ? [{ kind: target, id: 'target' }] : []
    const setupOffered = (capabilities: string[], online = true): boolean => {
      host.capabilities = capabilities
      host.online = online
      useAppStore.setState({ activeModal: 'new-workspace-composer', modalData: {} })
      render(<NewWorkspaceComposerModal />)
      const offered = !screen.getByRole<HTMLButtonElement>('button', { name: 'Agent setup' })
        .disabled
      cleanup()
      return offered
    }
    expect(setupOffered([capability])).toBe(true)
    expect(setupOffered([capability], false)).toBe(false)
    expect(setupOffered([])).toBe(false)
  }
)
