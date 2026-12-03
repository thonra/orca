import { useId } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import {
  resolveTabNamingPreferences,
  tabNamingModels,
  type TabNamingModel
} from '../../../../../../shared/text-generation/tab-naming-settings'
import { SettingsRow } from '../../form-controls/SettingsFormControls'

const modelKey = (model: TabNamingModel): string => JSON.stringify([model.agent, model.id])

export function TabNamingSettings({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (patch: Partial<GlobalSettings>) => void | Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const modelId = useId()
  const effortId = useId()
  const models = tabNamingModels(settings)
  const preferences = resolveTabNamingPreferences(settings)
  const model = models.find(
    (row) => row.agent === preferences?.agent && row.id === preferences.model
  )
  const efforts = model?.thinkingLevels ?? []
  return (
    <>
      <SettingsRow
        label={t('settings.agents.tabNamingModel', 'Tab naming model')}
        htmlFor={modelId}
        description={t(
          'settings.agents.tabNamingDescription',
          'Suggests names for Agent, Terminal, and Web tabs in Workspace tab actions.'
        )}
        control={
          <Select
            value={model ? modelKey(model) : ''}
            disabled={!models.length}
            onValueChange={(value) => {
              const choice = models.find((row) => modelKey(row) === value)
              if (choice) {
                void updateSettings({ tabNaming: { agent: choice.agent, model: choice.id } })
              }
            }}
          >
            <SelectTrigger id={modelId} size="xs" className="max-w-64">
              <SelectValue
                placeholder={t('settings.agents.tabNamingUnavailable', 'No naming model available')}
              />
            </SelectTrigger>
            <SelectContent>
              {models.map((row) => (
                <SelectItem key={modelKey(row)} value={modelKey(row)}>
                  {row.agentLabel} · {row.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      {preferences && efforts.length > 0 ? (
        <SettingsRow
          label={t('settings.agents.tabNamingEffort', 'Effort')}
          htmlFor={effortId}
          control={
            <Select
              value={preferences.effort ?? 'default'}
              onValueChange={(value) => {
                void updateSettings({
                  tabNaming: {
                    agent: preferences.agent,
                    model: preferences.model,
                    ...(value === 'default' ? {} : { effort: value })
                  }
                })
              }}
            >
              <SelectTrigger id={effortId} size="xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">
                  {t('settings.agents.tabNamingDefaultEffort', 'Model default')}
                </SelectItem>
                {efforts.map(({ id, label }) => (
                  <SelectItem key={id} value={id}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ) : null}
    </>
  )
}
