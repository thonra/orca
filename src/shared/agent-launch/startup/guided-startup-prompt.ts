import type { TuiAgentConfig } from '../catalog/tui-agent-config-types'
import { withWorkspaceBrowserGuidance } from '../../browser/automation/workspace-browser-guidance'

/** A prompt the agent reserves as a subcommand stays exact; any other carries the browser guidance. */
export function guidedStartupPrompt(config: TuiAgentConfig, prompt: string) {
  const rawPrompt = prompt.trim()
  const argvReserved = config.argvReservedPrompts?.includes(rawPrompt) === true
  return {
    argvReserved,
    trimmedPrompt: argvReserved ? rawPrompt : withWorkspaceBrowserGuidance(rawPrompt)
  }
}
