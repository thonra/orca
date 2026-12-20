import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { BotGroupMessage, BotGroupTurn as Turn } from '../../../../shared/bots/bot-group'
import type { useBotGroupFileContexts } from './BotGroupTranscriptOwner'
import type { BotGroupRoomLinks } from './use-bot-group-room-links'
import type { BotGroupTranscriptRows } from './bot-group-transcript-rows'

export type BotGroupTurnProps = {
  /** The group's host, which runs its members. */
  hostId: ExecutionHostId
  groupId?: string
  threadId?: string
  turn: Turn
  line?: BotGroupMessage
  detached?: true
  files: ReturnType<typeof useBotGroupFileContexts> extends Map<string, infer Context>
    ? Context | null
    : never
  roomLinks: BotGroupRoomLinks
  roomRows: BotGroupTranscriptRows
  tabId: string
  isVisible: boolean
  onStop: (botId: string) => void
  onReply: (botId: string) => void
  scrollMessageToTop: (element: HTMLElement) => void
}
