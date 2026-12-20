import { AttachedWorktreeCards } from '@/components/sidebar/AttachedWorktreeCards'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import { chatFoldSummary, type BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import {
  botSidebarWorkerPagingLabel,
  type BotSidebarChatTrailing,
  type BotSidebarChatView
} from '../../../../shared/bots/bot-sidebar-tree'
import type { Worktree } from '../../../../shared/worktree/types'
import { BotChatStatusSlot, useBotChatLabel } from './BotChatOriginIcon'
import { BotChatPaging, BotChatRowEnd, useBotChatPress } from './BotChatRowControls'
import { BotChatContextMenu, BotChatMoreButton, botChatHasMenu } from './BotChatRowMenu'
import { openBotSession } from './bot-session-open'
import {
  BotSidebarTaskFolderWorker,
  sidebarTaskFolderShown,
  type SidebarTaskFolderWorkers
} from './BotSidebarTaskFolderWorkers'

function chatTitle(t: ReturnType<typeof useTranslate>, chat: BotChatTreeChat): string {
  return chat.origin === 'home' ? t('bots.chats.home', 'Home Chat') : chat.title
}

function trailingText(
  t: Translate,
  trailing: BotSidebarChatTrailing | null,
  intlLocale: string
): string | null {
  if (!trailing) {
    return null
  }
  return trailing.kind === 'summary'
    ? chatFoldSummary(t, trailing.counts)
    : formatUiShortTimeAgo(trailing.at, intlLocale)
}

export function BotSidebarChat({
  bot,
  view,
  active,
  taskWorkers,
  folded,
  onOlderFocus,
  notes,
  lineageChildrenByParentIdentity,
  onStep,
  onLoadWorkers,
  onOpen
}: {
  bot: Bot
  view: BotSidebarChatView<Worktree>
  active: boolean
  taskWorkers: SidebarTaskFolderWorkers
  /** Listed under "Hide older". */
  folded: boolean
  /** The row's chat id when focus enters a listed older row (or its menu), null when it leaves. */
  onOlderFocus: (chatId: string | null) => void
  notes: ReadonlyMap<string, string>
  lineageChildrenByParentIdentity: ReadonlyMap<string, Worktree[]>
  onStep: (steps: number) => void
  onLoadWorkers: () => void
  onOpen: () => void
}): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const t = useTranslate()
  const { chat, foldable, open, lines, paging, steps } = view
  const { toggle, highlight } = useBotChatPress(bot, chat.chatId)
  const title = chatTitle(t, chat)
  const label = useBotChatLabel(chat, title)
  const trailing = trailingText(t, view.trailing, intlLocale)
  const taskShown = taskWorkers ? sidebarTaskFolderShown(steps, taskWorkers) : 0
  const nextTaskShown = taskWorkers ? sidebarTaskFolderShown(steps + 1, taskWorkers) : 0
  const taskRows = taskWorkers
    ? [...taskWorkers.running, ...taskWorkers.finished.slice(0, taskShown)]
    : []
  const moreCount =
    (paging?.count ?? 0) + nextTaskShown - Math.min(taskShown, taskWorkers?.finished.length ?? 0)
  const showMore = (): void => {
    if (taskWorkers && nextTaskShown > taskWorkers.finished.length && taskWorkers.unloaded) {
      onLoadWorkers()
    }
    // A failed or still pending page doesn't reveal more rows. Keep the control available.
    if (paging || nextTaskShown > taskShown) {
      onStep(steps + 1)
    }
  }
  // A press only switches to the chat; only the chevron shows or hides its workers. Pressed while
  // its chat is already in front, it flashes that chat's pane so the press visibly lands.
  const pressRow = (event: { detail: number; repeat?: boolean }): void => {
    if (event.detail > 1 || event.repeat) {
      return
    }
    if (active) {
      highlight()
    }
    if (chat.origin === 'home') {
      void openBotHomeTab(bot)
    } else {
      openBotSession(bot, chat.chatId)
    }
  }

  return (
    <div
      className="flex flex-col gap-1"
      data-bot-sidebar-older-chat={folded ? '' : undefined}
      onFocus={folded ? () => onOlderFocus(chat.chatId) : undefined}
      onBlur={folded ? () => onOlderFocus(null) : undefined}
    >
      <BotChatContextMenu bot={bot} chat={chat} onOpen={() => pressRow({ detail: 1 })}>
        {/* Its label names the slot's kind and state; pr-0.5 puts the chevron on the bot chevron's edge. */}
        <div
          role="button"
          data-bot-sidebar-chat={chat.chatId}
          aria-label={[label, trailing].filter(Boolean).join(' · ')}
          // The chat whose tab is in front reads as the current row, as the open workspace's does.
          aria-current={active ? 'true' : undefined}
          tabIndex={0}
          aria-expanded={foldable ? open : undefined}
          className={cn(
            'group/bot-chat flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md pr-0.5 pl-1 text-xs text-muted-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
            active && 'bg-sidebar-accent'
          )}
          onClick={pressRow}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              pressRow(event)
            }
          }}
        >
          <BotChatStatusSlot chat={chat} />
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-foreground',
              (chat.unread || active) && 'font-semibold'
            )}
          >
            {title}
          </span>
          <BotChatRowEnd
            text={trailing}
            fold={foldable ? { open, name: title, onToggle: () => toggle(open) } : null}
            menu={
              botChatHasMenu(chat) ? (
                <BotChatMoreButton bot={bot} chat={chat} onOpen={() => pressRow({ detail: 1 })} />
              ) : null
            }
            className="max-w-[60%]"
          />
        </div>
      </BotChatContextMenu>
      {open ? (
        <div className="ml-3 flex flex-col gap-1">
          <AttachedWorktreeCards
            roots={lines}
            lineageChildrenByParentIdentity={lineageChildrenByParentIdentity}
            compactLine
            lineOwnerHostId={bot.hostId}
            lineNotes={notes}
            onOpen={onOpen}
          />
          {taskRows.map((worker) => (
            <BotSidebarTaskFolderWorker key={worker.key} bot={bot} worker={worker} chat={title} />
          ))}
          <BotChatPaging
            more={
              moreCount
                ? [
                    {
                      label: botSidebarWorkerPagingLabel(t, { count: moreCount }),
                      onClick: showMore
                    }
                  ]
                : []
            }
            onFewer={steps > 0 ? () => onStep(0) : null}
            className="pr-2 pb-1 pl-1"
          />
        </div>
      ) : null}
    </div>
  )
}
