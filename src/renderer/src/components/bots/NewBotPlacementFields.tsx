import { useId, type ComponentProps, type ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { BotProjectGroupField } from './BotProjectGroupField'
import { BotProjectPicker } from './BotProjectPicker'
import { BotRunsOnPicker } from './BotRunsOnPicker'
import type { NewBotPlacement } from './use-new-bot-placement'

function PlacementField({
  label,
  detail,
  children
}: {
  label: string
  detail: string
  children: ReactNode
}): React.JSX.Element {
  const id = useId()
  return (
    <div
      role="group"
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-detail`}
      className="min-w-0 flex-1 basis-48 space-y-1"
    >
      <Label id={`${id}-label`} variant="settings">
        {label}
      </Label>
      {children}
      <p id={`${id}-detail`} className="text-2xs text-muted-foreground">
        {detail}
      </p>
    </div>
  )
}

export function NewBotPlacementFields({
  placement,
  onManageProjects,
  creating,
  ...runsOn
}: ComponentProps<typeof BotRunsOnPicker> & {
  placement: NewBotPlacement
  onManageProjects: (repoId: string | null) => void
  creating: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { host, busy } = runsOn.hostChoice
  return (
    <>
      <BotRunsOnPicker {...runsOn} />
      <div className="flex flex-wrap gap-x-2 gap-y-3">
        {placement.project.supported ? (
          <PlacementField
            label={t('bots.settingsView.project', 'Project')}
            detail={t('bots.new.projectDetail', 'The repo it works in by default.')}
          >
            <BotProjectPicker
              hostId={host.hostId}
              field={placement.project}
              onManageProjects={onManageProjects}
              disabled={creating}
            />
          </PlacementField>
        ) : null}
        <PlacementField
          label={t('bots.projectGroup.field', 'Project group')}
          detail={t('bots.new.projectGroupDetail', 'Where it’s listed in the sidebar.')}
        >
          <BotProjectGroupField
            group={placement.projectGroup}
            onChange={placement.setProjectGroup}
            hostId={host.hostId}
            disabled={creating}
            canCreate={!host.blocked && !busy}
          />
        </PlacementField>
      </div>
    </>
  )
}
