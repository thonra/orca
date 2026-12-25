// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { publishBots, setBotHostListing } from '@/lib/bot-catalog-snapshot'
import { publishBotGroups } from '@/lib/bot-group-catalog-snapshot'
import * as links from '@/lib/browser/navigation/http-link-destinations'
import { unansweredWindowApi } from '@/runtime/unanswered-window-api.test-fixture'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { createGlobalSettingsFixture } from '../../../../shared/settings/global-settings-test-fixture'
import { TooltipProvider } from '../ui/tooltip'
import { useNativeChatLinkClick } from '../native-chat/links/actions/use-native-chat-link-actions'
import StructuredAgentSessionPaneOverlayLayer from '../native-chat/pane/routing/StructuredAgentSessionPaneOverlayLayer'

const PAIRED: ExecutionHostId = 'runtime:paired'
const HOME = 'folder:crew-home'

function group(name: string): BotGroup {
  return {
    id: 'crew',
    name,
    hostId: 'local',
    revision: 1,
    createdAt: 0,
    folder: 'crew',
    folderWorkspaceId: 'crew-home',
    replyMode: { kind: 'mentions' },
    members: [],
    threads: []
  }
}

// Both hosts list a group with the same ids; the open tab is the paired host's.
beforeEach(() => {
  vi.stubGlobal('api', unansweredWindowApi())
  setBotHostListing({
    hosts: [
      { hostId: 'local', state: 'live' },
      { hostId: PAIRED, state: 'live' }
    ],
    updateNeeded: []
  })
  publishBots([], { threadReplies: false, webhooks: undefined }, 'local')
  publishBots([], { threadReplies: false, webhooks: undefined }, PAIRED)
  publishBotGroups([group('This computer’s crew')], 'local')
  publishBotGroups([group('Paired crew')], PAIRED)
  useAppStore.setState({
    settings: createGlobalSettingsFixture({
      openLinksInApp: true,
      terminalLinkClickBehavior: 'open'
    }),
    folderWorkspaces: [makeFolderWorkspace({ id: 'crew-home' })],
    activeGroupIdByWorktree: { [HOME]: 'pane' },
    groupsByWorktree: {
      [HOME]: [{ id: 'pane', worktreeId: HOME, activeTabId: 'room', tabOrder: ['room'] }]
    },
    unifiedTabsByWorktree: {
      [HOME]: [
        {
          id: 'room',
          entityId: 'crew',
          groupId: 'pane',
          worktreeId: HOME,
          executionHostId: PAIRED,
          contentType: 'room',
          label: '',
          customLabel: null,
          color: null,
          sortOrder: 0,
          createdAt: 0
        }
      ]
    }
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  publishBotGroups([], 'local')
  publishBotGroups([], PAIRED)
  setBotHostListing({ hosts: [], updateNeeded: [] })
  useAppStore.setState(useAppStore.getInitialState(), true)
})

it('shows the room of the host that owns the tab', async () => {
  render(
    <TooltipProvider>
      <StructuredAgentSessionPaneOverlayLayer worktreeId={HOME} isWorktreeActive />
    </TooltipProvider>
  )
  await waitFor(() => expect(useAppStore.getState().getTab('room')?.label).not.toBe(''), {
    timeout: 10_000
  })
  expect(useAppStore.getState().getTab('room')?.label).toBe('Paired crew')
})

it('opens a room link from the host that owns the tab', () => {
  const opened = vi.spyOn(links, 'openRoutedHttpLink').mockImplementation(() => {})
  const url = 'http://localhost:3000/preview'
  function RoomLink() {
    const click = useNativeChatLinkClick(
      { worktreeId: HOME, worktreePath: '/work', sourceTabId: 'room', runtimeEnvironmentId: null },
      () => {},
      { current: null }
    )
    return (
      <a href={url} onClick={(event) => click?.(event, url)}>
        Preview
      </a>
    )
  }

  fireEvent.click(render(<RoomLink />).getByRole('link'))

  // The paired host's browser is unreachable here, so this computer's Orca browser must not take over.
  expect(opened).toHaveBeenCalledExactlyOnceWith(
    url,
    expect.objectContaining({
      sourceOwner: { kind: 'runtime', runtimeEnvironmentId: 'paired' },
      forceDestination: 'system'
    })
  )
})
