import { getOrcaDispatchBriefPointerDispatchId } from '../../orchestration/workers/dispatch-brief-pointer'

export const WORKSPACE_BROWSER_GUIDANCE =
  'Use a dedicated CLI such as `gh`, an API or a connector when it can complete the task. ' +
  'For opening, inspecting, interacting with, screenshotting or choosing files on ordinary web pages, first use the Orca built-in browser in the target workspace when agent browser use is authorized. ' +
  "Read `orca skills get orca-cli --reference browser` with this session's Orca executable (ORCA_CLI_COMMAND when set). " +
  'Confirm the workspace, pass `--worktree <selector>` when opening a tab, and pin the returned `--page <id>` for subsequent actions. ' +
  'Use another browser when the user or project explicitly chooses it or the task requires an existing external tab or browser-specific capability. Availability of another browser tool or skill alone does not select it. ' +
  "Use Orca's headless browser on the same host for unattended work when supported. If Orca denies browser permission, report the reason and stop that browser action. If the workspace or needed capability is unavailable, state the specific limitation before using an authorized fallback. " +
  'Keep the existing identity, access controls and write authorization. Use the desktop app test entry point to verify Orca itself.'

export function withWorkspaceBrowserGuidance(prompt: string): string {
  if (
    !prompt ||
    prompt.trimStart().startsWith('/') ||
    // The worker reads these instructions in its brief; the pointer has a strict parser.
    getOrcaDispatchBriefPointerDispatchId(prompt) !== null ||
    prompt.includes(WORKSPACE_BROWSER_GUIDANCE)
  ) {
    return prompt
  }
  return `[Orca workspace tools] ${WORKSPACE_BROWSER_GUIDANCE} [/Orca workspace tools] ${prompt}`
}
