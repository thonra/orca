import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { translateSearchKeyword } from '../../search/settings-search-keywords'

export const WORKSPACE_AGENT_AUTO_LAUNCH_SECTION_ID = 'agents-workspace-auto-launch'

export function workspaceAgentAutoLaunchTitle(t: Translate): string {
  return t('settings.agents.workspaceAutoLaunch', 'Start the default agent in new workspaces')
}

export function workspaceAgentAutoLaunchDescription(t: Translate): string {
  return t(
    'settings.agents.workspaceAutoLaunchDescription',
    'Starts the saved default agent if it is available on this host. Off by default. You can always pick an agent for a single workspace.'
  )
}

export function getWorkspaceAgentAutoLaunchSearchEntry() {
  return {
    targetSectionId: WORKSPACE_AGENT_AUTO_LAUNCH_SECTION_ID,
    title: workspaceAgentAutoLaunchTitle(translate),
    description: workspaceAgentAutoLaunchDescription(translate),
    keywords: [
      ...translateSearchKeyword('settings.agents.defaultAgentAuto', 'Auto'),
      ...translateSearchKeyword('auto.components.settings.general.search.7baf524b04', 'workspace')
    ]
  }
}
