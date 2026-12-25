// The native sessions behind a group's seats: one per bot in each room.
import { randomUUID } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import type { BotGroupMember } from '../../shared/bots/bot-group'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { isNativeLocalLocation } from '../../shared/execution-host/execution-host'
import { requireStructuredHost, startBotSession } from './bot-chat-session'
import { closeMemberChat } from './bot-mail-chat'
import type { BotGroupRuntime } from './bot-group-runtime'
import type { NewBotGroupSeatPermissions } from './bot-home-permission-sync'

/** One background native session per bot; if any fails to start, the others close. */
export async function startMembers(
  groups: BotGroupRuntime,
  bots: readonly Bot[],
  permissions: NewBotGroupSeatPermissions,
  deploymentId?: string
): Promise<BotGroupMember[]> {
  const host = deploymentId ? await requireStructuredHost(groups.runtime) : null
  const started = await Promise.allSettled(
    bots.map(async (bot) => {
      const sessionId = `bot-group-member-${deploymentId ? `${deploymentId}-${bot.id}` : randomUUID()}`
      const saved = host?.deps.store.getRecord(sessionId)
      if (saved && host) {
        const store = host.deps.store
        if (
          !isNativeLocalLocation(saved.location) ||
          saved.location.workspaceId !== folderWorkspaceKey(bot.folderWorkspaceId) ||
          saved.provider !== bot.agent ||
          (store.isSessionTabRetired(sessionId) && !store.isSessionInBackground(sessionId))
        ) {
          throw new Error('A saved group member chat does not match its deployed bot.')
        }
        if (!store.isSessionInBackground(sessionId)) {
          await host.setSessionTabVisibility(sessionId, false, undefined, { background: true })
        }
      } else {
        await startBotSession(groups.runtime, bot, { sessionId, background: true })
      }
      permissions.record(bot, sessionId)
      return { botId: bot.id, sessionId }
    })
  )
  const members = started.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  const failed = started.find((result) => result.status === 'rejected')
  if (failed) {
    if (!deploymentId) {
      await closeSessions(groups, members)
    }
    throw failed.reason
  }
  return members
}

export async function closeSessions(
  groups: BotGroupRuntime,
  sessions: readonly BotGroupMember[]
): Promise<void> {
  // Settled, so one session that will not close never leaves the others open.
  await Promise.allSettled(sessions.map((member) => closeMemberChat(groups.runtime, member)))
}
