import { createElement, type ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentSessionLatestTurn } from '../../../src/shared/agent-session/agent-session-wire'
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { BotGroupRoomRow } from '../../../src/shared/bots/bot-group-room-order'
import { structuredAgentSessionHostSupport } from '../session/native-chat/agent-session/mobile-structured-agent-session-host-support'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { MobileBotGroupPost } from './MobileBotGroupPost'
import { MobileBotGroupReader, useMobileBotGroupSessions } from './MobileBotGroupReader'

const { live } = vi.hoisted(() => ({ live: { session: {} } }))

vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios },
  StyleSheet: { create: (x: unknown) => x, hairlineWidth: 1 },
  useColorScheme: () => 'light',
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  Appearance: { getColorScheme: () => 'light', addChangeListener: () => ({ remove() {} }) }
}))
vi.mock(
  'lucide-react-native',
  () => new Proxy({}, { get: (_, name) => String(name), has: () => true })
)
vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(options?.[name] ?? ''))
}))
// The live chat behind the room: the test hands over what a host would have sent.
vi.mock('../session/native-chat/agent-session/use-mobile-structured-agent-session', () => ({
  useMobileStructuredAgentSession: () => live.session
}))
vi.mock('./avatars/MobileBotAvatar', () => ({ MobileBotAvatar: 'View' }))
vi.mock('./MobileBotGroupPeerRequestLine', () => ({ MobileBotGroupPeerRequestLine: () => null }))
vi.mock('./MobileBotGroupRemoteAsk', () => ({ MobileBotGroupRemoteAsk: () => null }))
vi.mock('../session/native-chat/visual/MobileNativeChatVisual', () => ({
  useMobileNativeChatVisualRenderer: () => ({})
}))
vi.mock(
  '../session/native-chat/transcript/projection/use-mobile-native-chat-message-detail',
  () => ({
    useMobileNativeChatMessageDetail: (messages: unknown) => ({ messages, detail: {} })
  })
)
vi.mock(
  '../session/native-chat/transcript/message-actions/MobileNativeChatRowOverlaysHost',
  () => ({
    MobileNativeChatRowOverlaysHost: ({ children }: { children: ReactNode }) => children
  })
)
vi.mock('../session/native-chat/transcript/messages/MobileNativeChatMessage', () => ({
  MobileNativeChatMessage: () => null
}))
vi.mock('../session/native-chat/transcript/messages/MobileNativeChatMessageTime', () => ({
  MobileNativeChatMessageTime: () => null
}))

const NOW = 1_700_000_000_000
const STARTED_AT = NOW - 2 * 60 * 60 * 1000

const post: BotGroupRoomRow = {
  id: 'post-1',
  groupId: 'group-1',
  sequence: 1,
  createdAt: STARTED_AT,
  author: { kind: 'owner' },
  text: '@Atlas migrate the storefront',
  turns: [
    {
      botId: 'bot-1',
      botName: 'Atlas',
      avatar: null,
      sessionId: 'session-1',
      agent: 'codex',
      operationId: 'op-1'
    }
  ]
}
const accepted: AgentJournalSubmission = {
  clientMessageId: 'op-1',
  fence: 1,
  payloadFingerprint: 'fingerprint',
  dispatchState: 'accepted',
  providerItemId: null,
  reason: null,
  submittedAt: STARTED_AT,
  resolvedAt: STARTED_AT
}
// The page starts long after the post and the turn's own row, which is where the start time sits.
const recentStep: AgentJournalRenderItem = {
  itemId: 'step-900',
  revision: 1,
  sequence: 900,
  observedAt: NOW - 1_000,
  turnScope: { kind: 'turn', turnItemId: 'turn-1' },
  body: { kind: 'tool-call', name: 'ReadFile', input: {}, state: 'completed' }
}

const loadEarlier = vi.fn(async () => {})
const client: RpcClient = {
  sendRequest: async () => ({ id: 'r1', ok: true, result: {} }),
  subscribe: () => () => {},
  getState: () => 'connected',
  getReconnectAttempt: () => 0,
  getLastConnectedAt: () => null,
  updateTerminalSubscriptionViewport: () => {},
  onStateChange: () => () => {},
  notifyForeground: () => {},
  close: () => {}
}
const readerTurn = { sessionId: 'session-1', agent: 'codex', operationIds: ['op-1'] } as const
const support = structuredAgentSessionHostSupport([])

function sent(items: AgentJournalRenderItem[], latestTurn?: AgentSessionLatestTurn): void {
  const submissions = [accepted]
  live.session = {
    journal: { items, submissions, latestTurn },
    submissions,
    isWorking: true,
    queued: { holds: () => false },
    session: { status: 'ready', hasMore: true, loadEarlier }
  }
}

function Room(): React.JSX.Element {
  const { report, updates } = useMobileBotGroupSessions()
  return (
    <>
      <MobileBotGroupReader
        turn={readerTurn}
        client={client}
        support={support}
        visible
        connected
        report={report}
        onError={() => {}}
      />
      <MobileBotGroupPost
        message={post}
        client={client}
        botFolderById={new Map()}
        updates={updates}
        fontScale={1}
        onStop={() => {}}
        onReply={() => {}}
      />
    </>
  )
}

let room: ReactTestRenderer | undefined
function open(): void {
  act(() => {
    room = create(createElement(Room))
  })
}
const shown = (): string => JSON.stringify(room?.toJSON())

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  loadEarlier.mockClear()
})
afterEach(() => {
  act(() => room?.unmount())
  vi.useRealTimers()
})

it('times a member whose turn started before the loaded page, then settles it', () => {
  const latest = {
    itemId: 'turn-1',
    observedAt: STARTED_AT,
    openerOperationId: 'op-1',
    turn: { turnId: 't-1', state: 'running', startedAt: STARTED_AT }
  } satisfies AgentSessionLatestTurn
  sent([recentStep], latest)
  open()
  expect(shown()).not.toContain('Starting…')
  expect(shown()).toContain('Working for 2h')
  expect(shown()).toContain('Stop Atlas')
  expect(loadEarlier).not.toHaveBeenCalled()

  sent([recentStep], {
    ...latest,
    turn: { ...latest.turn, state: 'completed', outcome: 'success', durationMs: 7_260_000 }
  })
  act(() => room?.update(createElement(Room)))
  expect(shown()).toContain('Worked for 2h 1m')
  expect(shown()).not.toContain('Stop Atlas')
})

it('keeps a member starting while the running turn belongs to another post', () => {
  sent([], {
    itemId: 'turn-0',
    observedAt: STARTED_AT,
    openerOperationId: 'op-0',
    turn: { turnId: 't-0', state: 'running', startedAt: STARTED_AT }
  })
  open()
  expect(shown()).toContain('Starting…')
  expect(shown()).not.toContain('Working for')
})
