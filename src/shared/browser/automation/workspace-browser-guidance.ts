import { getOrcaDispatchBriefPointerDispatchId } from '../../orchestration/workers/dispatch-brief-pointer'

export const WORKSPACE_BROWSER_GUIDANCE =
  'Use a dedicated CLI such as `gh`, an API or a connector when it can complete the task. ' +
  'For opening, inspecting, interacting with, screenshotting or choosing files on ordinary web pages, first use the Orca built-in browser in the target workspace when agent browser use is authorized. ' +
  "Read `orca skills get orca-cli --reference browser` with this session's Orca executable (ORCA_CLI_COMMAND when set). " +
  'Confirm the workspace, pass `--worktree <selector>` when opening a tab, and pin the returned `--page <id>` for subsequent actions. ' +
  'Use another browser when the user or project explicitly chooses it or the task requires an existing external tab or browser-specific capability. Availability of another browser tool or skill alone does not select it. ' +
  "Use Orca's headless browser on the same host for unattended work when supported. If Orca denies browser permission, report the reason and stop that browser action. If the workspace or needed capability is unavailable, state the specific limitation before using an authorized fallback. " +
  'Keep the existing identity, access controls and write authorization. Use the desktop app test entry point to verify Orca itself.'

const GUIDANCE_OPEN = '[Orca workspace tools]'
const GUIDANCE_CLOSE = '[/Orca workspace tools]'
const UNCLOSED_GUIDANCE = `${GUIDANCE_OPEN} ${WORKSPACE_BROWSER_GUIDANCE}`
const GUIDANCE_BLOCK = `${UNCLOSED_GUIDANCE} ${GUIDANCE_CLOSE}`

/** The guidance follows the user's words, which agents and Orca both take titles from. */
export function withWorkspaceBrowserGuidance(prompt: string): string {
  if (
    !prompt ||
    // A slash or shell command would take the guidance as its arguments.
    /^\s*[/!]/.test(prompt) ||
    // The worker reads these instructions in its brief; the pointer has a strict parser.
    getOrcaDispatchBriefPointerDispatchId(prompt) !== null ||
    prompt.includes(WORKSPACE_BROWSER_GUIDANCE)
  ) {
    return prompt
  }
  return `${prompt}${prompt.includes('\n') ? '\n\n' : ' '}${GUIDANCE_BLOCK}`
}

/** The words the user sent, around a guidance block that may be cut short by a limit or first, as earlier builds put it. */
export function withoutWorkspaceBrowserGuidance(prompt: string): string {
  const text = withoutPastedContentTags(prompt.trim())
  const open = text.indexOf(GUIDANCE_OPEN)
  const length = open === -1 ? 0 : guidanceBlockLength(text.slice(open))
  return length === 0
    ? prompt
    : `${text.slice(0, open).trimEnd()} ${text.slice(open + length).trimStart()}`.trim()
}

/** How much of a text that opens with the marker is guidance; 0 when someone only wrote the marker. */
function guidanceBlockLength(text: string): number {
  const close = text.indexOf(GUIDANCE_CLOSE)
  if (close !== -1) {
    return close + GUIDANCE_CLOSE.length
  }
  if (GUIDANCE_BLOCK.startsWith(text.replace(/(?:\u2026|\.{3})$/, ''))) {
    return text.length
  }
  // Structured chats send the guidance without a closing marker.
  return text.startsWith(UNCLOSED_GUIDANCE) ? UNCLOSED_GUIDANCE.length : 0
}

/** Claude wraps a long pasted launch prompt whole, and a cut one has lost its closing tag. */
function withoutPastedContentTags(text: string): string {
  const open = /^<pasted_content(?: id="[^"<>\r\n]{1,64}")?>/.exec(text)
  if (!open) {
    return text
  }
  const close = text.lastIndexOf('</pasted_content')
  return text.slice(open[0].length, close === -1 ? undefined : close).trim()
}
