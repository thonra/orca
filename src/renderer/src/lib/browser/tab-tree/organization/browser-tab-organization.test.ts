import type * as RuntimeRpcCallModule from '@/runtime/rpc/calls/runtime-rpc-call'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { webviewRegistry } from '@/components/browser-pane/host-guest/webview-registry'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import {
  drawTabsFromMain,
  type TabsDrawnFromMain
} from '@/store/slices/tabs/tabs-drawn-from-main.test-fixture'
import type { GuestUserInput } from '../../../../../../shared/browser/guest-lifecycle/browser-guest-organization'
import { workspacePinTarget } from '../browser-tab-tree-projection'
import {
  applyBrowserTabOrganization,
  previewBrowserTabOrganization
} from './browser-tab-organization'
import { selectBrowserTabOrganization } from './browser-tab-organization-plan'

const WORKSPACE = 'folder:garden'
const LIVE_URL = 'https://example.com/'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (importOriginal) => {
  const { runtimeRpcClientWithLayoutApply } =
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  return runtimeRpcClientWithLayoutApply({
    ...(await importOriginal<typeof RuntimeRpcCallModule>()),
    // A page whose controls and text cannot be verified, like most real sites.
    callRuntimeRpc: vi
      .fn()
      .mockImplementation(async (_target: unknown, _method: string, params: { page: string }) => ({
        committedUrl: 'https://example.com/',
        documentRevision: params.page,
        text: `Sampled at ${performance.now()}`,
        textCompleteness: 'unknown',
        inputState: 'unknown',
        partitionId: 'persist:garden'
      }))
  })
})
vi.mock('@/runtime/workspace-layout/frames/runtime-layout-client', async (importOriginal) =>
  (
    await import('@/runtime/workspace-layout/testing/layout-apply-test-transport.test-fixture')
  ).runtimeLayoutClientWithTestFrames(await importOriginal())
)

const initial = useAppStore.getState()
const signal = new AbortController().signal
const userInput = new Map<string, GuestUserInput>()
let main: TabsDrawnFromMain | undefined

const openPageIds = (): string[] =>
  Object.values(useAppStore.getState().browserPagesByWorkspace)
    .flat()
    .map((page) => page.id)

async function openPage(url: string): Promise<string> {
  const state = useAppStore.getState()
  const tab = state.createBrowserTab(WORKSPACE, url, { activate: false, title: 'Garden' })
  await main!.settle()
  const pageId = useAppStore.getState().browserPagesByWorkspace[tab.id][0].id
  useAppStore.getState().updateBrowserPageState(pageId, { loading: false })
  const view = {
    getWebContentsId: () => openPageIds().indexOf(pageId) + 1,
    getURL: () => LIVE_URL,
    isLoadingMainFrame: () => false
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: organizing tabs only reads the ID, URL and loading state of a guest.
  webviewRegistry.set(pageId, view as unknown as Electron.WebviewTag)
  userInput.set(pageId, 'none')
  return pageId
}

beforeEach(async () => {
  vi.stubGlobal('window', {
    api: {
      browser: {
        getGuestOrganizationEvidence: async ({ browserPageId }: { browserPageId: string }) => ({
          url: LIVE_URL,
          navigationRevision: 1,
          inputSafe: false,
          closeBlock: 'frames',
          userInput: userInput.get(browserPageId),
          submitted: false,
          emptyRedirect: false,
          gone: false
        })
      }
    }
  })
  useAppStore.setState({
    folderWorkspaces: [makeFolderWorkspace({ id: 'garden' })],
    activeWorktreeId: WORKSPACE
  })
  main = await drawTabsFromMain(useAppStore)
})

afterEach(() => {
  main?.close()
  webviewRegistry.clear()
  userInput.clear()
  const { remoteBrowserPageHandlesByPageId } = useAppStore.getState()
  useAppStore.setState({ ...initial, remoteBrowserPageHandlesByPageId }, true)
  vi.unstubAllGlobals()
})

it('closes only a chosen duplicate, and not after someone types in it', async () => {
  // The address as typed has no trailing slash, unlike the URL that the page reports.
  const [first, second] = [await openPage('https://example.com'), await openPage(LIVE_URL)]
  const workspace = useAppStore.getState().getKnownWorktreeById(WORKSPACE)
  const selection = { owner: workspacePinTarget(workspace!), scope: 'workspace' } as const
  const plan = await previewBrowserTabOrganization(selection, new Set(['duplicates']), signal)
  expect(plan?.closes.map(({ candidate }) => candidate.page.pageId)).toEqual([second])

  await applyBrowserTabOrganization(selectBrowserTabOrganization(plan!, new Set()), signal)
  expect(openPageIds()).toEqual([first, second])

  userInput.set(second, 'detected')
  expect((await applyBrowserTabOrganization(plan!, signal)).skipped).toMatchObject([
    { page: { pageId: second }, reason: 'input' }
  ])
  expect(openPageIds()).toEqual([first, second])

  userInput.set(second, 'none')
  await applyBrowserTabOrganization(plan!, signal)
  expect(openPageIds()).toEqual([first])
})
