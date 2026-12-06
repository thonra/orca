import React, { useEffect } from 'react'
import { Server } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { openBotHome, openBotHomeTab, updateBot } from '@/lib/bot-catalog'
import {
  endSharedBotPendingOpen,
  rememberSharedBotOpen,
  useSharedBotPendingOpen
} from '@/lib/shared-bot-pending-open'
import { endTeammateView } from '@/runtime/teammate-view/teammate-view-owner'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import {
  homeOfPersonWorkspace,
  isPersonWorkspaceKey
} from '../../../../shared/workspace/identity/person-workspace-key'
import { useAppStore } from '@/store'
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
import { BotShareMark, useBotShareLine } from './sharing/BotShareMark'
import {
  sharedBotHostOf,
  useSharedBotHostOf
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { BotTeamShareDialogHost } from './team-share/BotTeamShareDialogHost'
import { useBotPanelSharing } from './team-share/use-bot-panel-sharing'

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
  const { workspaceId, status, hostLabel, down, offline, description, line, limit, now } = details
  const isUnread = home.isUnread && !offline
  const upNextNew = useBotUpNextUnseen(bot)
  const age = offline ? null : botRowLineAge(line, now, intlLocale)
  const shareLine = useBotShareLine(bot)
  const pendingOpen = useSharedBotPendingOpen()
  const opening = pendingOpen?.hostId === bot.hostId && pendingOpen.botId === bot.id
  // A teammate's agent: its owner's computer runs it, named by the share mark, and only the owner manages it.
  const shared = useSharedBotHostOf(bot.hostId) !== null
  const foldedStatus = fold?.folded ? botFoldLiveStatus(fold.counts) : null
  const foldMark =
    foldedStatus === 'permission' ? foldedStatus : status === 'working' ? 'working' : foldedStatus
  const hostPill = hostLabel && !shared ? <BotRowHostIcon label={hostLabel} /> : null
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
  const { sharing, setSharing, sharingOffered } = useBotPanelSharing()
  return (
    <>
      <BotSidebarRow
        avatar={<BotAvatar bot={bot} className="size-8 rounded-md text-sm" />}
        name={bot.name}
        nameMark={shareLine ? <BotShareMark line={shareLine} /> : null}
        workspaceId={workspaceId}
        hostId={bot.hostId}
        status={offline ? null : status}
        // The badge alone says it: its tip names the limit and when it resumes.
        stopTip={!offline && limit ? usageLimitStopBadgeTip(t, limit.stop, now, intlLocale) : null}
        isUnread={isUnread}
        isActive={isActive || opening}
        expanded={fold ? !fold.folded : undefined}
        dimmed={bot.paused || offline}
        actionsDisabled={offline || shared}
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
              down={down}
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
        menuItems={
          shared ? null : (
            <BotRowMenuItems
              bot={bot}
              home={home}
              offline={offline}
              onShare={sharingOffered ? () => setSharing('people') : undefined}
            />
          )
        }
        menuFooter={shared ? null : <BotRowMenuFooter bot={bot} offline={offline} />}
      />
      {sharing === 'people' ? (
        <BotTeamShareDialogHost bot={bot} onClose={() => setSharing(null)} />
      ) : null}
    </>
  )
}

/** Opens the bot's home as clicking its sidebar row does; false when its home can't open yet. */
// Each row open; a missing Home's open still out yields to any later one.
let rowOpenClick = 0

export function openBotFromSidebar(bot: Bot, onOpened: () => void): boolean {
  endSharedBotPendingOpen()
  rowOpenClick += 1
  const home = folderWorkspaceKey(bot.folderWorkspaceId)
  const active = useAppStore.getState().activeWorktreeId
  // Clicking the agent's row while viewing a teammate's workspace leaves the view (settling unsaved edits first).
  if (active && isPersonWorkspaceKey(active) && homeOfPersonWorkspace(active) === home) {
    endTeammateView(home, 'agent-row', onOpened)
    return true
  }
  if (openBotHome(bot)) {
    onOpened()
    return true
  }
  // A shared agent its host hasn't listed has no home to open yet: it opens once listed.
  if (rememberSharedBotOpen(bot, (listed, current) => openBotHomeTab(listed, { current }))) {
    onOpened()
    return true
  }
  // A listed shared agent whose Home row this window lacks: read the host's list, then open, unless a
  // later click or the user going elsewhere replaced this one meanwhile.
  const start = useAppStore.getState()
  if (sharedBotHostOf(bot.hostId) && !start.getKnownWorktreeById(home, bot.hostId)) {
    const click = rowOpenClick
    const current = (): boolean => {
      const now = useAppStore.getState()
      return (
        click === rowOpenClick &&
        now.activeView === start.activeView &&
        (now.activeWorktreeId === start.activeWorktreeId || now.activeWorktreeId === home)
      )
    }
    void openBotHomeTab(bot, { current }).then((opened) => opened && onOpened())
    return true
  }
  return false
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
