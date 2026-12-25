// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import type { AddRepoDialogHostedController } from '@/components/sidebar/project-admission/host-selection/use-add-repo-hosted-controller'
import { TooltipProvider } from '@/components/ui/tooltip'
import { matchesBotProjectGroupFilter } from '@/lib/bot-project-group-filter'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { publicRuntimeEnvironment } from '@/runtime/rpc/testing/paired-runtime-environment-test-fixture'
import { useAppStore } from '@/store'
import { setWebBotProjectGroup } from '@/web/preload-api/preferences/web-bot-project-groups'
import {
  BOTS_CREATE_RUNTIME_CAPABILITY,
  BOTS_PROJECT_BINDING_RUNTIME_CAPABILITY
} from '../../../../../shared/bot-runtime-capabilities'
import { runtimeEnvironmentStatusFromSnapshot } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { RUNTIME_PROTOCOL_VERSION } from '../../../../../shared/remote-runtime/protocol/protocol-version'
import type { BotShareReview } from '../../../../../shared/bots/bot-share-received'
import type { Project, ProjectHostSetup } from '../../../../../shared/project/project-types'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import type { BotCreateParams } from '../../../../../shared/rpc-contract/bots-params'
import BotTemplatesDialog from '../templates/BotTemplatesDialog'
import { openBotTemplates } from '../templates/bot-templates-open'
import { LazyBotCreationDialog } from './lazy-bot-dialogs'
import { NewBotDialog } from './NewBotDialog'

const createBot = vi.hoisted(() => vi.fn())

vi.mock('@/lib/bot-catalog', () => ({
  createBot,
  openBotHomeTab: async () => true,
  useBots: () => [],
  useHostBots: () => []
}))
vi.mock('../use-bot-agent-choices', () => ({
  useNewBotAgentMenu: () => ({ model: { state: 'loading' }, choices: ['codex'] })
}))
// The real dialog reads folders over IPC; this is what it reports once a folder is added.
vi.mock('@/components/sidebar/project-admission/dialog/AddRepoDialog', () => ({
  default: ({ hosted }: { hosted: AddRepoDialogHostedController }) =>
    hosted.open ? (
      <button
        type="button"
        onClick={() => {
          useAppStore.setState({
            projects: [{ ...project('docs-site', 'Docs site'), sourceRepoIds: ['repo-docs'] }]
          })
          hosted.onProjectAdded('repo-docs')
          hosted.onOpenChange(false)
        }}
      >
        Add to {hosted.defaultHostId}
      </button>
    ) : null
}))

const bot = { id: 'bot-1', name: 'Pebble', hostId: 'local' } as const

const group = (id: string, name: string): ProjectGroup => ({
  id,
  name,
  parentPath: null,
  parentGroupId: null,
  createdFrom: 'manual',
  tabOrder: 0,
  isCollapsed: false,
  color: null,
  createdAt: 1,
  updatedAt: 1
})

const project = (id: string, displayName: string): Project => ({
  id,
  displayName,
  badgeColor: '#0ea5e9',
  sourceRepoIds: [],
  createdAt: 1,
  updatedAt: 1
})

const onPairedServer: ProjectHostSetup = {
  id: 'setup-remote',
  projectId: 'build-farm',
  hostId: 'runtime:server-1',
  repoId: 'repo-remote',
  path: '/srv/build-farm',
  displayName: 'Build farm',
  setupState: 'ready',
  setupMethod: 'imported-existing-folder',
  createdAt: 1,
  updatedAt: 1
}

const shared: BotShareReview = {
  reviewId: 'review-1',
  shareId: 'share-1',
  versionId: 'version-1',
  publisher: null,
  publishedAt: '2026-01-01T00:00:00Z',
  bot: {
    schemaVersion: 1,
    name: 'Pebble',
    purpose: 'Watches releases.',
    agentHint: 'codex',
    skills: [],
    tools: [],
    connectors: [],
    schedules: [],
    eventSuggestions: [],
    memory: []
  },
  files: [],
  flags: [],
  leftOut: [],
  avatarDataUrl: null
}

beforeEach(() => {
  createBot.mockReset().mockResolvedValue(bot)
  vi.stubGlobal('api', {
    ui: { setBotProjectGroup: setWebBotProjectGroup },
    botDraft: {
      generate: async () => ({
        status: 'ready',
        reply: 'Drafted.',
        draft: { name: 'Pebble', purpose: 'Watches releases.' }
      }),
      cancel: async () => {}
    }
  })
  useAppStore.setState({
    projectGroups: [group('storefront', 'Storefront'), group('docs', 'Docs')],
    projects: [project('shop-web', 'Shop web'), project('build-farm', 'Build farm')],
    projectHostSetups: [onPairedServer],
    botProjectGroups: { filter: 'all', assignments: {} },
    localDetectedAgentIdsByContext: { host: ['claude'] },
    ensureNativeDetectedAgents: async () => ['claude']
  })
})
afterEach(() => {
  cleanup()
  useAppStore.getState().closeModal()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const confirm = vi.fn(async () => true)

function show(dialog: React.JSX.Element): void {
  confirm.mockClear()
  render(
    <ConfirmationDialogContext.Provider value={confirm}>
      <TooltipProvider>{dialog}</TooltipProvider>
    </ConfirmationDialogContext.Provider>
  )
}

async function openFromSidebar(): Promise<HTMLElement> {
  show(
    <LazyBotCreationDialog mode="new" onClose={() => {}} onCreated={() => {}} onImport={() => {}} />
  )
  return screen.findByLabelText('Name')
}

const field = (name: string): HTMLElement => screen.getByRole('group', { name })

async function chooseProject(name: string): Promise<void> {
  fireEvent.click(within(field('Project')).getByRole('button', { name: 'Link to a project' }))
  fireEvent.click(await screen.findByRole('option', { name }))
  await within(field('Project')).findByText(name)
}

async function chooseGroup(name: string): Promise<void> {
  fireEvent.click(within(field('Project group')).getByRole('button'))
  fireEvent.click(await screen.findByRole('option', { name }))
  await within(field('Project group')).findByText(name)
}

async function create(): Promise<BotCreateParams> {
  const before = createBot.mock.calls.length
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(createBot.mock.calls.length).toBe(before + 1))
  return createBot.mock.calls[before][1]
}

it('lists a new bot in the project group the Bots list is filtered to', async () => {
  useAppStore.getState().setBotProjectGroupFilter({ hostId: 'local', id: 'storefront' })
  fireEvent.change(await openFromSidebar(), { target: { value: 'Pebble' } })
  expect((await create()).projectGroupScope).toEqual({
    groupId: 'storefront',
    executionHostId: 'local'
  })
  await waitFor(() =>
    expect(matchesBotProjectGroupFilter(useAppStore.getState().botProjectGroups, bot)).toBe(true)
  )
})

it('makes a standalone, ungrouped bot when nothing is filtered or chosen', async () => {
  fireEvent.change(await openFromSidebar(), { target: { value: 'Pebble' } })
  const params = await create()
  expect(params.projectGroupScope).toBeNull()
  expect(params).not.toHaveProperty('projectId')
  expect(useAppStore.getState().botProjectGroups.assignments).toEqual({})
})

const openers: Record<string, () => Promise<void>> = {
  'by hand': async () => {
    fireEvent.change(await openFromSidebar(), { target: { value: 'Pebble' } })
  },
  'with Smart': async () => {
    const name = await openFromSidebar()
    fireEvent.click(await screen.findByRole('button', { name: 'Smart' }))
    fireEvent.change(await screen.findByLabelText('Message'), { target: { value: 'release bot' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(name).toHaveProperty('value', 'Pebble'))
  },
  'from a template': async () => {
    openBotTemplates()
    show(<BotTemplatesDialog />)
    fireEvent.click(screen.getAllByRole('button', { name: /^Use/ })[0])
    await screen.findByLabelText('Name')
  },
  'from a shared link': async () => {
    show(
      <NewBotDialog
        open
        onOpenChange={() => {}}
        fromShare={{ review: shared, toolIds: [], onBack: () => {}, onMoved: () => {} }}
      />
    )
    await screen.findByLabelText('Name')
  }
}

it.each(Object.keys(openers))(
  'binds the chosen project and leaves the group alone, made %s',
  async (how) => {
    await openers[how]()
    await chooseGroup('Docs')
    await chooseProject('Shop web')
    expect(await create()).toMatchObject({
      projectId: 'shop-web',
      projectGroupScope: { groupId: 'docs', executionHostId: 'local' }
    })
  }
)

it('keeps the chosen project when the group changes and when the name is refused', async () => {
  const name = await openFromSidebar()
  fireEvent.change(name, { target: { value: 'Pebble' } })
  await chooseProject('Shop web')
  await chooseGroup('Storefront')
  createBot.mockRejectedValueOnce(
    new RuntimeRpcCallError({
      id: 'create',
      ok: false,
      error: { code: 'runtime_error', message: 'bot_name_taken' },
      _meta: { runtimeId: 'runtime' }
    })
  )
  await create()
  await waitFor(() => expect(name.getAttribute('aria-invalid')).toBe('true'))
  fireEvent.change(name, { target: { value: 'Pebble Two' } })
  expect(await create()).toMatchObject({
    name: 'Pebble Two',
    projectId: 'shop-web',
    projectGroupScope: { groupId: 'storefront' }
  })
})

it('offers and sends only a project on the chosen host', async () => {
  useAppStore.setState({
    runtimeEnvironments: [publicRuntimeEnvironment({ id: 'server-1', name: 'Build server' })],
    runtimeStatusByEnvironmentId: new Map([
      [
        'server-1',
        runtimeEnvironmentStatusFromSnapshot({
          status: {
            runtimeId: 'runtime-1',
            rendererGraphEpoch: 1,
            graphStatus: 'ready',
            authoritativeWindowId: null,
            liveTabCount: 0,
            liveLeafCount: 0,
            protocolVersion: RUNTIME_PROTOCOL_VERSION,
            capabilities: [BOTS_CREATE_RUNTIME_CAPABILITY, BOTS_PROJECT_BINDING_RUNTIME_CAPABILITY]
          },
          environmentId: 'server-1',
          pairingRevision: 1,
          sequence: 1,
          checkedAt: 1,
          verification: 'verified',
          transport: 'ready'
        })
      ]
    ])
  })
  show(<NewBotDialog open onOpenChange={() => {}} initialName="Pebble" />)
  await chooseProject('Shop web')
  fireEvent.click(screen.getByRole('combobox', { name: /Host/ }))
  fireEvent.click(await screen.findByRole('option', { name: /Build server/ }))
  fireEvent.click(
    await within(field('Project')).findByRole('button', { name: 'Link to a project' })
  )
  await screen.findByRole('option', { name: 'Build farm' })
  expect(screen.queryByRole('option', { name: 'Shop web' })).toBeNull()
  fireEvent.click(screen.getByRole('option', { name: 'Build farm' }))
  await within(field('Project')).findByText('Build farm')
  expect(await create()).toMatchObject({ projectId: 'build-farm' })
  expect(createBot.mock.calls[0][0]).toBe('runtime:server-1')
})

it('adds a project from here, choosing it and keeping what was typed', async () => {
  const name = await openFromSidebar()
  fireEvent.change(name, { target: { value: 'Pebble' } })
  await chooseGroup('Storefront')
  fireEvent.click(within(field('Project')).getByRole('button', { name: 'Link to a project' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Add project…' }))
  fireEvent.click(await screen.findByText('Add to local'))
  await within(field('Project')).findByText('Docs site')
  expect(await create()).toMatchObject({
    name: 'Pebble',
    projectId: 'docs-site',
    projectGroupScope: { groupId: 'storefront' }
  })
})

it('goes back to the templates, asking first when only a project was chosen', async () => {
  openBotTemplates()
  show(<BotTemplatesDialog />)
  const back = async (): Promise<void> => {
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
    await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull())
    expect(screen.getByRole('dialog', { name: 'Bot templates' })).toBeTruthy()
  }

  fireEvent.click(screen.getByRole('button', { name: 'Blank bot' }))
  await screen.findByLabelText('Name')
  await back()
  expect(confirm).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Blank bot' }))
  await screen.findByLabelText('Name')
  await chooseProject('Shop web')
  await back()
  expect(confirm).toHaveBeenCalledOnce()
})
