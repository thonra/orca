import { useContext } from 'react'
import { FolderTree } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { botRefKey, type BotRef } from '@/lib/bot-hosts'
import { BotProjectGroupField } from '../BotProjectGroupField'
import { SettingsControlsOffContext, SettingsInsetRow } from './BotSettingsRows'

export function BotProjectGroupSetting({ bot }: { bot: BotRef }): React.JSX.Element {
  const t = useTranslate()
  const controlsOff = useContext(SettingsControlsOffContext)
  const group = useAppStore((s) => s.botProjectGroups.assignments[botRefKey(bot)])
  const assign = useAppStore((s) => s.setBotProjectGroup)
  return (
    <SettingsInsetRow
      icon={<FolderTree />}
      title={t('bots.projectGroup.field', 'Project group')}
      wrapEnd
      endClassName="min-w-0 max-w-1/2 @max-[300px]/settings-view:max-w-full"
      end={
        <BotProjectGroupField
          group={group ?? null}
          hostId={bot.hostId}
          canCreate={!controlsOff}
          onChange={(next) => assign(bot, next)}
        />
      }
    />
  )
}
