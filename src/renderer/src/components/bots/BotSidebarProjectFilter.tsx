import { useMemo } from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import {
  matchesBotProjectGroupFilter,
  matchesTeamProjectGroupFilter
} from '@/lib/bot-project-group-filter'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { BotProjectGroupPicker } from './BotProjectGroupPicker'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'

export function useBotProjectEntries(
  enabled: boolean,
  ...sources: Parameters<typeof getHostKeyedBotSidebarEntries>
) {
  const grouping = useAppStoreKey('botProjectGroups')
  const [bots, groups, homes] = sources
  const all = useMemo(
    () => getHostKeyedBotSidebarEntries(bots, groups, homes),
    [bots, groups, homes]
  )
  const filtered = enabled && grouping.filter !== 'all'
  const savedEntries = useMemo(
    () =>
      filtered
        ? all.filter((entry) =>
            entry.kind === 'bot'
              ? matchesBotProjectGroupFilter(grouping, entry.bot)
              : matchesTeamProjectGroupFilter(grouping, entry.group)
          )
        : all,
    [all, filtered, grouping]
  )
  return { savedEntries, filtered }
}

export function BotSidebarProjectFilter({
  empty,
  onNewBot
}: {
  empty: boolean
  onNewBot: () => void
}) {
  const filter = useAppStoreKey('botProjectGroups', (groups) => groups.filter)
  const t = useTranslate()
  return (
    <div className="flex shrink-0 flex-col px-2 pt-1 pb-1.5">
      <BotProjectGroupPicker
        sidebar
        value={filter}
        onChange={appStoreActions.setBotProjectGroupFilter}
      />
      {filter !== 'all' && empty && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 py-2 text-xs text-muted-foreground">
          <span>
            {filter === 'default'
              ? t('bots.projectGroup.emptyDefault', 'No ungrouped bots yet.')
              : t('bots.projectGroup.empty', 'No bots in this group yet.')}
          </span>
          <Button type="button" variant="link" size="inlineText" onClick={onNewBot}>
            {t('bots.section.newBot', 'New bot')}
          </Button>
        </div>
      )}
    </div>
  )
}
