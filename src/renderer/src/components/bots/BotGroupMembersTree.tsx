import { LineageGuides } from '@/components/sidebar/worktree-list/rows/lineage-guides'
import { useWorktreeActivityStatus } from '@/components/sidebar/workspace-card/activity/use-worktree-activity-status'
import StatusIndicator from '@/components/sidebar/workspace-card/surface/StatusIndicator'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { cn } from '@/lib/class-names'
import { getWorktreeStatusLabel } from '@/lib/workspace/activity/worktree-status'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroupRemoteMember } from '../../../../shared/bots/bot-group'
import { foldBotStatus } from '../../../../shared/bots/bot-row-status'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { WorktreeStatus } from '../../../../shared/worktree/row-display/worktree-status-rollup'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { BotAvatar, CarriedBotAvatar } from './avatars/BotAvatar'
import { openBotFromSidebar } from './BotRow'
import { useBotHostLabel } from './use-bot-host-label'

export type BotGroupTreeMember = { key: string } & (
  | { bot: Bot; remote?: BotGroupRemoteMember }
  | { bot: null; remote: BotGroupRemoteMember }
)

// Start under the group face and end just before each member's avatar.
const MEMBER_BRANCH = { x: 25, to: 36 }
const AVATAR_CLASS = 'size-4 rounded text-3xs'

export function BotGroupMembersTree({
  id,
  open,
  members,
  activeWorkspaceId,
  activeHostId,
  onOpen
}: {
  id: string
  open: boolean
  members: readonly BotGroupTreeMember[]
  activeWorkspaceId: string | null
  activeHostId: ExecutionHostId | null
  onOpen: () => void
}): React.JSX.Element {
  return (
    <ul id={id} hidden={!open}>
      {open &&
        members.map(({ key, bot, remote }, index) => (
          <li
            key={key}
            className="relative [--worktree-lineage-title-center:50%]"
            style={{ paddingLeft: MEMBER_BRANCH.to }}
          >
            <LineageGuides
              guides={{
                rails: null,
                branch: { ...MEMBER_BRANCH, last: index === members.length - 1 },
                stem: null
              }}
              before={0}
              hidden={false}
            />
            {bot ? (
              <ListedMemberRow
                bot={bot}
                computer={remote?.computer}
                active={
                  activeWorkspaceId === folderWorkspaceKey(bot.folderWorkspaceId) &&
                  (!activeHostId || activeHostId === bot.hostId)
                }
                onOpen={onOpen}
              />
            ) : (
              <MemberRow
                name={remote.name}
                detail={remote.computer}
                avatar={
                  <CarriedBotAvatar
                    name={remote.name}
                    avatar={remote.avatar}
                    className={AVATAR_CLASS}
                  />
                }
                disabled
              />
            )}
          </li>
        ))}
    </ul>
  )
}

function ListedMemberRow({
  bot,
  computer,
  active,
  onOpen
}: {
  bot: Bot
  computer?: string
  active: boolean
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const home = useAppStoreFields(['folderWorkspaces', 'repos', 'projectGroups'], (s) =>
    selectFolderWorkspaceOnHost(s, bot.folderWorkspaceId, bot.hostId)
  )
  const offline = useBotHostOffline(bot.hostId)
  const hostLabel = useBotHostLabel(bot.hostId) ?? computer
  const activity = useWorktreeActivityStatus(folderWorkspaceKey(bot.folderWorkspaceId))
  const status = foldBotStatus(activity, bot.paused)
  const detail = [
    hostLabel,
    offline
      ? t('bots.row.disconnected', 'Disconnected')
      : bot.paused
        ? t('bots.row.paused', 'Paused')
        : null
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <MemberRow
      name={bot.name}
      avatar={<BotAvatar bot={bot} className={AVATAR_CLASS} />}
      active={active}
      unread={!offline && home?.isUnread}
      disabled={offline || !home}
      dimmed={bot.paused}
      status={!offline && (status === 'permission' || status === 'working') ? status : undefined}
      detail={detail}
      onOpen={() => openBotFromSidebar(bot, onOpen)}
    />
  )
}

function MemberRow({
  name,
  avatar,
  active,
  unread,
  disabled,
  dimmed,
  status,
  detail,
  onOpen
}: {
  name: string
  avatar: React.ReactNode
  active?: boolean
  unread?: boolean
  disabled: boolean
  dimmed?: boolean
  status?: WorktreeStatus
  detail: string
  onOpen?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className={cn('rounded-sm ps-1', active && 'bg-sidebar-accent', dimmed && 'opacity-60')}>
      <Button
        type="button"
        variant="ghost-inset"
        size="tree-row"
        className="w-full min-w-0 justify-start"
        aria-current={active ? 'true' : undefined}
        disabled={disabled}
        title={detail ? `${name} · ${detail}` : name}
        onClick={onOpen}
      >
        {avatar}
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-start text-worktree-sidebar-foreground',
            unread ? 'font-semibold' : 'font-normal'
          )}
        >
          {name}
        </span>
        {detail ? (
          <span className="max-w-[45%] truncate text-3xs text-muted-foreground">{detail}</span>
        ) : null}
        {unread ? <span className="sr-only">{t('bots.chats.unread', 'Unread')}</span> : null}
        {status ? (
          <StatusIndicator
            status={status}
            showTooltip={false}
            role="img"
            aria-label={getWorktreeStatusLabel(status)}
          />
        ) : null}
      </Button>
    </div>
  )
}
