import { useContext, useRef, useState } from 'react'
import { FolderTree } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { botRefKey, type BotRef } from '@/lib/bot-hosts'
import { botProjectGroupScope } from '@/lib/bot-project-group-scope'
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
  bot: BotRef
  update: (updates: BotUpdateParams['updates']) => Promise<Bot | null>
}): React.JSX.Element {
  const t = useTranslate()
  const controlsOff = useContext(SettingsControlsOffContext)
  const group = useAppStore((s) => s.botProjectGroups.assignments[botRefKey(bot)])
  const assign = useAppStore((s) => s.setBotProjectGroup)
  const sendsScope = useBotHostHas(bot.hostId, BOTS_PROJECT_GROUP_SCOPE_RUNTIME_CAPABILITY)
  const saving = useRef(false)
  const [pending, setPending] = useState(false)

  const changeGroup = (next: BotProjectGroupRef | null): void => {
    if (saving.current) {
      return
    }
    if (!sendsScope) {
      assign(bot, next)
      return
    }
    saving.current = true
    setPending(true)
    void update({ projectGroupScope: botProjectGroupScope(bot.hostId, next) })
      .then((saved) => {
        if (saved) {
          assign(bot, next)
        }
      })
      .finally(() => {
        saving.current = false
        setPending(false)
      })
  }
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
          disabled={controlsOff || pending}
          canCreate={!controlsOff && !pending}
          onChange={changeGroup}
        />
      }
    />
  )
}
