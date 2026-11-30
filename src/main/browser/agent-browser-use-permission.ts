import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { BrowserError } from './browser-error'
import { assertTeamAllowsBrowserUse } from './browser-team-policy'

export type AgentBrowserUseSettings = Pick<GlobalSettings, 'agentBrowserUseEnabled'>

export function isAgentBrowserUseDenied(error: unknown): boolean {
  return (
    error instanceof BrowserError &&
    (error.code === 'agent_browser_use_disabled' || error.code === 'browser_use_disabled')
  )
}

export function assertAgentBrowserUseAllowed(settings: AgentBrowserUseSettings): void {
  assertTeamAllowsBrowserUse()
  if (settings.agentBrowserUseEnabled !== true) {
    throw new BrowserError(
      'agent_browser_use_disabled',
      'Agent browser use is turned off on this Orca host.'
    )
  }
}
