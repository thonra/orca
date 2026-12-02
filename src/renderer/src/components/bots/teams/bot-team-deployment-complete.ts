import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { stampBotHost } from '@/lib/bot-catalog-snapshot'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { stampBotGroupHost } from '@/lib/bot-group-catalog-snapshot'
import { refreshBotHost } from '@/lib/bot-host-refresh'
import { botRefKey } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import type { BotTeamDeployment } from '../../../../../shared/bots/bot-team-deployment'
import { saveBotTeamRecovery, type BotTeamRecovery } from './bot-team-recovery'

export async function displayBotTeamDeployment(
  entry: BotTeamRecovery,
  result: BotTeamDeployment,
  t: Translate,
  onClose: () => void
): Promise<void> {
  const destination = { id: entry.projectGroupId, hostId: entry.hostId }
  const store = useAppStore.getState()
  const group = result.group && stampBotGroupHost(entry.hostId, result.group)
  const groupPlacement = group?.projectGroupId
    ? { id: group.projectGroupId, hostId: group.hostId }
    : 'all'
  const bot = result.bots[0] && stampBotHost(entry.hostId, result.bots[0])
  let placement =
    bot &&
    (result.sidebarAssignments?.[bot.id] ?? store.botProjectGroups.assignments[botRefKey(bot)])
  if (!group && bot && result.createdSingle && !placement) {
    store.setBotProjectGroup(bot, destination)
    placement = destination
  }
  store.setBotProjectGroupFilter(!group && bot ? (placement ?? 'default') : groupPlacement)
  saveBotTeamRecovery(entry, true)
  onClose()
  toast.success(
    group
      ? t('bots.teams.deployed', 'Deployed {{name}}', { name: group.name })
      : t('bots.teams.botCreated', 'Created {{name}}', { name: bot?.name })
  )
  try {
    await refreshBotHost(entry.hostId)
    if (group) {
      await openBotGroup(group)
    } else if (bot) {
      await openBotHomeTab(bot)
    }
  } catch {
    toast.error(
      t('bots.teams.openFailed', 'The deployment finished. Open it from the Bots sidebar.')
    )
  }
}
