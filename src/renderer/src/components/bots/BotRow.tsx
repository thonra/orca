import React, { useEffect } from 'react'
import { Server } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { openBotHome, updateBot } from '@/lib/bot-catalog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useBotUpNextUnseen } from '@/lib/bot-up-next-unseen'
import type { Bot } from '../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import { botErrorMessage } from './bot-presentation'
import {
  botFoldLiveStatus,
  type BotWorkspaceLiveCounts
} from '../../../../shared/bots/bot-sidebar-workspaces'
import { BotAvatar } from './BotAvatar'
import { BotSidebarFoldToggle } from './BotSidebarFoldToggle'
import { botRowLineAge, BotRowLineView } from './BotRowActivityLine'
import { BotRowMenuFooter, BotRowMenuItems } from './BotRowContextMenu'
import { BotSidebarRow } from './BotSidebarRow'
import { revealBotHome } from './BotHoverNeedsYou'
import { BotHoverDetails, useBotRowDetails } from './BotHoverDetails'
import { usageLimitStopBadgeTip } from './BotUsageLimitMark'
import { BotUpNextCount } from './BotUpNextCount'
import { revealBotUpNext } from './bot-up-next-reveal'
import { setBotPurpose } from './bot-purpose-cache'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'

type BotRowFold = {
  folded: boolean
  total: number
  counts: BotWorkspaceLiveCounts
  onToggle: () => void
}

type BotRowProps = {
  bot: Bot
  home: FolderWorkspace
  isActive: boolean
  onOpen: () => void
  /** The fold toggle for a bot with workspaces. */
  fold?: BotRowFold | null
  /** The Bots section's reorder: this row is where a drag starts. */
  dragHandle?: boolean
  beginRename?: boolean
  onBeginRenameConsumed?: () => void
}

export function BotRow({
  bot,
  home,
  isActive,
  onOpen,
  fold = null,
  dragHandle = false,
  beginRename = false,
  onBeginRenameConsumed
}: BotRowProps): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const details = useBotRowDetails(bot, home)
  const { workspaceId, status, hostLabel, offline, description, line, limit, now } = details
  const isUnread = home.isUnread && !offline
  const upNextNew = useBotUpNextUnseen(bot)
  const age = offline ? null : botRowLineAge(line, now)
  const hostPill = hostLabel ? <BotRowHostIcon label={hostLabel} /> : null
  const foldedStatus = fold?.folded ? botFoldLiveStatus(fold.counts) : null
  const foldMark =
    foldedStatus === 'permission' ? foldedStatus : status === 'working' ? 'working' : foldedStatus
  // The Bots search matches purposes from what each listed row shows; it never reads SOUL.md.
  const purposeKey = botSidebarEntryKey(bot)
  useEffect(() => {
    setBotPurpose(purposeKey, description)
  }, [purposeKey, description])
  useEffect(() => () => setBotPurpose(purposeKey, null), [purposeKey])

  // Opening never unfolds; only the chevron folds. A double-click's second click renames, a held key repeats.
  const open = (event: { detail: number; repeat?: boolean }): void => {
    if (!(event.detail > 1 || event.repeat)) {
      openBotFromSidebar(bot, onOpen)
    }
  }
  return (
    <BotSidebarRow
      avatar={<BotAvatar bot={bot} className="size-8 rounded-md text-sm" />}
      name={bot.name}
      workspaceId={workspaceId}
      hostId={bot.hostId}
      status={offline ? null : status}
      // The badge alone says it: its tip names the limit and when it resumes.
      stopTip={!offline && limit ? usageLimitStopBadgeTip(t, limit.stop, now, intlLocale) : null}
      isUnread={isUnread}
      isActive={isActive}
      expanded={fold ? !fold.folded : undefined}
      dimmed={bot.paused || offline}
      actionsDisabled={offline}
      dragHandle={dragHandle}
      beginRename={beginRename}
      onBeginRenameConsumed={onBeginRenameConsumed}
      onOpen={open}
      onRename={async (name) => {
        try {
          await updateBot(bot, { name })
        } catch (error) {
          throw new Error(botErrorMessage(error))
        }
      }}
      age={age}
      line={
        // Time by the name, Up next count under it; both end where the fold strip starts.
        line || description || fold || upNextNew > 0 || hostPill || offline ? (
          <BotRowLineView
            line={line}
            fallback={description}
            unread={isUnread}
            now={now}
            disconnected={offline}
            leading={hostPill}
            trailing={
              upNextNew > 0 && !offline ? (
                <BotUpNextCount
                  count={upNextNew}
                  onReveal={() => {
                    if (openBotFromSidebar(bot, onOpen)) {
                      revealBotUpNext(bot.id)
                    }
                  }}
                />
              ) : null
            }
          />
        ) : null
      }
      trailing={
        fold ? (
          <BotSidebarFoldToggle
            name={bot.name}
            folded={fold.folded}
            mark={offline ? null : foldMark}
            onToggle={fold.onToggle}
          />
        ) : null
      }
      hoverDetails={(keyboardFocus) => (
        <BotHoverDetails
          bot={bot}
          details={details}
          showHostOnFocus={keyboardFocus}
          onOpenHome={() => openBotHomePanelFromSidebar(bot, onOpen)}
        />
      )}
      menuItems={<BotRowMenuItems bot={bot} home={home} offline={offline} />}
      menuFooter={<BotRowMenuFooter bot={bot} offline={offline} />}
    />
  )
}

/** Opens the bot's home as clicking its sidebar row does; false when its home can't open yet. */
export function openBotFromSidebar(bot: Bot, onOpened: () => void): boolean {
  if (!openBotHome(bot)) {
    return false
  }
  onOpened()
  return true
}

export function openBotHomePanelFromSidebar(bot: Bot, onOpened: () => void): void {
  if (openBotFromSidebar(bot, onOpened)) {
    revealBotHome()
  }
}

/** A paired server's bot: a glyph on its second line, the server's name in its tooltip, so the
 *  line keeps its width for what the bot is doing. */
function BotRowHostIcon({ label }: { label: string }): React.JSX.Element {
  const t = useTranslate()
  const tip = t('bots.row.runsOn', 'Runs on {{host}}', { host: label })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={tip} className="flex shrink-0 items-center">
          <Server className="size-3" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  )
}
