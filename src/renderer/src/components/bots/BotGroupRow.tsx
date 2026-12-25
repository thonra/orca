import { useAppStoreKey } from '@/store/use-app-store-keys'
import React, { useId, useMemo, useState } from 'react'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import { Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { createAgentStatusEpochSelector } from '@/lib/agent-status/evidence/agent-status-epoch-selector'
import { useNow } from '@/lib/window-activity/use-now'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { openBotGroup } from '@/lib/bot-group-catalog'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { BotAvatar } from './avatars/BotAvatar'
import { botRowLineAge, BotHoverLatestLine, BotRowLineView } from './BotRowActivityLine'
import type { BotRowLine } from './bot-row-activity-line'
import { botGroupStatus } from '../../../../shared/bots/bot-group-status'
import { useMovedGroupStatus } from './bot-feed-home-status'
import { botGroupRowLine } from '../../../../shared/bots/bot-sidebar-entries'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'
import { BotSidebarRow, type BotSidebarRowSelection } from './BotSidebarRow'
import { BotRowWindowMenuItems } from './BotRowWindowMenuItems'
import { BotGroupMembersTree, type BotGroupTreeMember } from './BotGroupMembersTree'
import { botErrorMessage, botErrorText } from './bot-presentation'
import { botGroupFaces } from '../../../../shared/bots/bot-group-face-layout'
import { BotGroupFaces } from './BotGroupFaces'
import { WindowMarkerBadge } from '@/components/window-ownership/WindowMarkerBadge'
import { routeWorkspaceSelectionToOwner } from '@/lib/workspace/ownership/window-ownership-client'
import {
  getSidebarWorkspaceMarkerWindowKey,
  useWindowOwnershipIndex
} from '@/lib/workspace/ownership/window-ownership-index'

const createBotGroupStatusSelector = () =>
  createAgentStatusEpochSelector((state: AppState, group: Pick<BotGroup, 'members' | 'threads'>) =>
    botGroupStatus(group, state.agentStatusByPaneKey, Date.now())
  )

/** A group in the Bots section: its members' faces, then the room's newest post. */
export function BotGroupRow({
  group,
  home,
  botsByRef,
  isActive,
  activeWorkspaceId,
  activeHostId,
  open,
  onToggle,
  onOpen,
  onManageMembers,
  onSavePreset,
  onDelete,
  beginRename,
  onBeginRenameConsumed,
  selection,
  dragHandle = false
}: {
  group: BotGroup
  home: FolderWorkspace
  botsByRef: ReadonlyMap<string, Bot>
  isActive: boolean
  activeWorkspaceId: string | null
  activeHostId: ExecutionHostId | null
  open: boolean
  onToggle: () => void
  onOpen: () => void
  onManageMembers: () => void
  onSavePreset?: () => void
  onDelete: () => void
  beginRename?: boolean
  onBeginRenameConsumed?: () => void
  selection?: BotSidebarRowSelection
  dragHandle?: boolean
}): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const t = useTranslate()
  const treeId = useId()
  const offline = useBotHostOffline(group.hostId)
  const workspaceId = folderWorkspaceKey(home.id)
  const ownershipIndex = useWindowOwnershipIndex()
  const windowMarkerKey = getSidebarWorkspaceMarkerWindowKey(
    workspaceId,
    group.hostId,
    ownershipIndex
  )
  const now = useNow(60_000)
  const hidePaused = useAppStoreKey('botSidebarView', (value) => value.hidePausedBots)
  const roster = useMemo(() => getGroupTreeMembers(group, botsByRef), [group, botsByRef])
  const visibleMembers = hidePaused ? roster.filter(({ bot }) => !bot?.paused) : roster
  const foldable = visibleMembers.length > 0 && !windowMarkerKey
  const members = roster.flatMap(({ bot }) => bot ?? [])
  // Recompute only when agentStatusEpoch or group changes (turn/state updates and freshness ticks).
  const [selectGroupStatus] = useState(createBotGroupStatusSelector)
  const storeStatus = useAppStore((state) =>
    windowMarkerKey ? null : selectGroupStatus(state, group)
  )
  const movedStatus = useMovedGroupStatus(group, Boolean(windowMarkerKey))
  const status = windowMarkerKey ? movedStatus : storeStatus
  const line: BotRowLine = {
    kind: 'activity',
    place: null,
    ...botGroupRowLine(
      group,
      roster.map(({ bot, remote }) => bot ?? remote),
      t('bots.groups.you', 'You')
    )
  }
  return (
    <>
      <BotSidebarRow
        entryKey={botSidebarEntryKey(group)}
        beginRename={beginRename}
        onBeginRenameConsumed={onBeginRenameConsumed}
        selection={selection}
        avatar={
          members.length >= 2 ? (
            <BotGroupFaces faces={botGroupFaces(members, botRefKey)} className="size-8" slot={32} />
          ) : (
            <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-input text-muted-foreground">
              <Users aria-hidden className="size-4" />
            </span>
          )
        }
        name={group.name}
        windowBadge={
          windowMarkerKey ? <WindowMarkerBadge windowKey={windowMarkerKey} variant="icon" /> : null
        }
        windowMarkerKey={windowMarkerKey}
        windowMarkerStatus={status === 'working' ? status : null}
        workspaceId={workspaceId}
        hostId={group.hostId}
        status={status}
        isUnread={home.isUnread}
        isActive={isActive && !windowMarkerKey}
        dragHandle={dragHandle}
        onOpen={(event) => {
          if (event.detail > 1 || event.repeat) {
            return
          }
          if (routeWorkspaceSelectionToOwner(workspaceId, group.hostId)) {
            return
          }
          void openBotGroup(group)
            .then((roomId) => {
              if (roomId !== null) {
                onOpen()
              }
            })
            .catch((error: unknown) => toast.error(botErrorText(error)))
        }}
        onRename={async (name) => {
          try {
            await callBotRpc(group, 'bots.groups.update', {
              groupId: group.id,
              revision: group.revision,
              name
            })
          } catch (error) {
            throw new Error(botErrorMessage(error))
          }
        }}
        age={windowMarkerKey ? null : botRowLineAge(line, now, intlLocale)}
        line={
          windowMarkerKey ? null : <BotRowLineView line={line} unread={home.isUnread} now={now} />
        }
        fold={foldable ? { open, name: group.name, controls: treeId, onToggle } : null}
        hoverDetails={() => (
          <BotGroupHoverDetails
            group={group}
            members={members}
            latest={<BotHoverLatestLine line={line} now={now} />}
          />
        )}
        menuHeader={
          <BotRowWindowMenuItems
            bot={group}
            home={home}
            windowKey={windowMarkerKey}
            offline={offline}
          />
        }
        menuItems={
          <>
            <ContextMenuItem onSelect={onManageMembers}>
              <Users className="size-3.5" />
              {t('bots.groups.manageMembersMenu', 'Manage members…')}
            </ContextMenuItem>
            {onSavePreset &&
            group.hostId === LOCAL_EXECUTION_HOST_ID &&
            !isPairedWebClientWindow() ? (
              <ContextMenuItem onSelect={onSavePreset}>
                {t('bots.teams.saveGroupPreset', 'Save as team preset…')}
              </ContextMenuItem>
            ) : null}
          </>
        }
        menuFooter={
          <>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 className="size-3.5" />
              {t('bots.groups.deleteGroupMenu', 'Delete group…')}
            </ContextMenuItem>
          </>
        }
      />
      {foldable ? (
        <BotGroupMembersTree
          id={treeId}
          open={open}
          members={visibleMembers}
          activeWorkspaceId={activeWorkspaceId}
          activeHostId={activeHostId}
          onOpen={onOpen}
        />
      ) : null}
    </>
  )
}

function getGroupTreeMembers(
  group: BotGroup,
  botsByRef: ReadonlyMap<string, Bot>
): BotGroupTreeMember[] {
  // Remote member IDs route through the room owner's pairings. Here only this host's pairings resolve.
  const canRouteRemote = group.hostId === LOCAL_EXECUTION_HOST_ID && !isPairedWebClientWindow()
  return [
    ...group.members.flatMap(({ botId }) => {
      const key = botRefKey({ hostId: group.hostId, id: botId })
      const bot = botsByRef.get(key)
      return bot ? [{ key, bot }] : []
    }),
    ...(group.remoteMembers ?? []).map((remote) => {
      const key = botRefKey({
        hostId: toRuntimeExecutionHostId(remote.environmentId),
        id: remote.botId
      })
      return { key, bot: (canRouteRemote && botsByRef.get(key)) || null, remote }
    })
  ]
}

function BotGroupHoverDetails({
  group,
  members,
  latest
}: {
  group: BotGroup
  members: readonly Bot[]
  /** The row's second line, whole. */
  latest: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <div className="break-words text-[13px] font-semibold leading-snug text-foreground">
        {group.name}
      </div>
      <div className="flex flex-col gap-1.5">
        {members.map((bot) => (
          <div key={botRefKey(bot)} className="flex items-center gap-2 text-xs text-foreground">
            <BotAvatar bot={bot} className="size-5 rounded text-2xs" />
            <span className="min-w-0 truncate">{bot.name}</span>
          </div>
        ))}
      </div>
      {latest}
    </div>
  )
}
