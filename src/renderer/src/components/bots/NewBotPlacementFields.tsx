import type { ComponentProps } from 'react'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type { BotProjectGroupRef } from '../../../../shared/bots/bot-project-groups'
import { BotProjectGroupField } from './BotProjectGroupField'
import { BotRunsOnPicker } from './BotRunsOnPicker'

export function NewBotPlacementFields({
  projectGroup,
  onProjectGroupChange,
  creating,
  ...runsOn
}: ComponentProps<typeof BotRunsOnPicker> & {
  projectGroup: BotProjectGroupRef | null
  onProjectGroupChange: (group: BotProjectGroupRef | null) => void
  creating: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { host, busy } = runsOn.hostChoice
  return (
    <>
      <BotRunsOnPicker {...runsOn} />
      <div className="space-y-1">
        <Label variant="settings">{t('bots.projectGroup.field', 'Project group')}</Label>
        <BotProjectGroupField
          group={projectGroup}
          onChange={onProjectGroupChange}
          hostId={host.hostId}
          disabled={creating}
          canCreate={!host.blocked && !busy}
        />
      </div>
    </>
  )
}
