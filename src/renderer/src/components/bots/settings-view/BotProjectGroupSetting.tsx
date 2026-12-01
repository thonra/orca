import { useContext, useRef, useState } from 'react'
import { FolderTree } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { botRefKey } from '@/lib/bot-hosts'
import { botHomeProjectGroup, botProjectGroupScope } from '@/lib/bot-project-group-scope'
import { useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_PROJECT_GROUP_SCOPE_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotProjectGroupRef } from '../../../../../shared/bots/bot-project-groups'
import type { BotUpdateParams } from '../../../../../shared/rpc-contract/bots-params'
import { BotProjectGroupField } from '../BotProjectGroupField'
import { SettingsControlsOffContext, SettingsInsetRow } from './BotSettingsRows'

export function BotProjectGroupSetting({
  bot,
  update
}: {
  bot: Bot
  update: (updates: BotUpdateParams['updates']) => Promise<Bot | null>
}): React.JSX.Element {
  const t = useTranslate()
  const controlsOff = useContext(SettingsControlsOffContext)
  const group = useAppStore((s) => s.botProjectGroups.assignments[botRefKey(bot)])
  const assign = useAppStore((s) => s.setBotProjectGroup)
  const catalog = useAppStore((s) => s.projectGroups)
  const sendsScope = useBotHostHas(bot.hostId, BOTS_PROJECT_GROUP_SCOPE_RUNTIME_CAPABILITY)
  const hostScopeAvailable = sendsScope && !controlsOff && bot.agent === 'claude'
  const homeGroup = hostScopeAvailable
    ? botHomeProjectGroup(bot.hostId, bot.projectGroupScope, catalog)
    : 'unavailable'
  const homeLabel = t('bots.projectGroup.homeField', 'Home Chat project group')
  const sidebarLabel = t('bots.projectGroup.sidebarField', 'Sidebar project group')
  const saving = useRef(false)
  const [pending, setPending] = useState(false)

  const changeGroup = (next: BotProjectGroupRef | null): void => {
    if (saving.current || !hostScopeAvailable) {
      return
    }
    saving.current = true
    setPending(true)
    void update({ projectGroupScope: botProjectGroupScope(bot.hostId, next) }).finally(() => {
      saving.current = false
      setPending(false)
    })
  }
  return (
    <>
      <SettingsInsetRow
        icon={<FolderTree />}
        title={homeLabel}
        wrapEnd
        endClassName="min-w-0 max-w-1/2 @max-[300px]/settings-view:max-w-full"
        end={
          <BotProjectGroupField
            group={homeGroup}
            fieldLabel={homeLabel}
            ungroupedLabel={t('bots.projectGroup.ungrouped', 'Ungrouped')}
            hostId={bot.hostId}
            disabled={!hostScopeAvailable || pending}
            canCreate={hostScopeAvailable && !pending}
            onChange={changeGroup}
          />
        }
      />
      <SettingsInsetRow
        icon={<FolderTree />}
        title={sidebarLabel}
        wrapEnd
        endClassName="min-w-0 max-w-1/2 @max-[300px]/settings-view:max-w-full"
        end={
          <BotProjectGroupField
            group={group ?? null}
            fieldLabel={sidebarLabel}
            hostId={bot.hostId}
            canCreate={!controlsOff}
            onChange={(next) => assign(bot, next)}
          />
        }
      />
    </>
  )
}
