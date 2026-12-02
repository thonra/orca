import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import type { SettingsHostScope } from '../../host-scope/settings-host-scope'
import {
  getHostSettingUnsupportedNote,
  getHostSettingUpdateFailedMessage,
  useHostSetting,
  useSettingsHostLabel
} from '../../host-scope/use-host-setting'
import {
  workspaceAgentAutoLaunchDescription,
  workspaceAgentAutoLaunchTitle
} from './workspace-agent-auto-launch-copy'

export function WorkspaceAgentAutoLaunchSetting({
  settings,
  hostScope
}: {
  settings: GlobalSettings
  hostScope: SettingsHostScope
}): React.JSX.Element {
  const t = useTranslate()
  const host = useSettingsHostLabel(hostScope.target)
  const updateSettings = useAppStore((s) => s.updateSettingsOrThrow)
  const { setting, update } = useHostSetting({
    owner: hostScope.target,
    settingKey: 'autoLaunchAgentOnWorkspaceCreate',
    localSettings: settings,
    updateLocalSettings: updateSettings,
    updateFailedMessage: getHostSettingUpdateFailedMessage(host, t)
  })
  const enabled = setting.state === 'ready' && setting.value
  return (
    <SettingsSwitchRow
      label={workspaceAgentAutoLaunchTitle(t)}
      description={
        setting.state === 'unsupported'
          ? getHostSettingUnsupportedNote(host, t)
          : workspaceAgentAutoLaunchDescription(t)
      }
      checked={enabled}
      disabled={setting.state !== 'ready' || !hostScope.available}
      onChange={() => void update(!enabled)}
    />
  )
}
