import type { PiAgentKind } from '../../../../shared/agent-launch/catalog/pi-agent-kind'
import { WORKSPACE_BROWSER_GUIDANCE } from '../../../../shared/browser/automation/workspace-browser-guidance'

/** Posts the prompt, then gives a terminal agent in a workspace the browser guidance once. */
export function getPiBeforeAgentStartSourceLines(
  kind: PiAgentKind,
  ctxParam: string,
  captureSessionMetadata: readonly string[]
): string[] {
  return [
    `  onStatus('before_agent_start', (event${ctxParam}) => {`,
    ...captureSessionMetadata,
    "    post('before_agent_start', { prompt: event.prompt ?? '' })",
    ...browserGuidanceSourceLines(kind),
    '  })'
  ]
}

function browserGuidanceSourceLines(kind: PiAgentKind): string[] {
  if (kind === 'prime-agent') {
    return []
  }
  return [
    '    if (!process.env.ORCA_WORKTREE_ID || !process.env.ORCA_PANE_KEY || process.env.ORCA_STRUCTURED_SESSION) return',
    `    const guidance = ${JSON.stringify(WORKSPACE_BROWSER_GUIDANCE)}`,
    '    const prompt = event.systemPrompt',
    '    if (Array.isArray(prompt) && !prompt.includes(guidance)) return { systemPrompt: [...prompt, guidance] }',
    '    if (typeof prompt === "string" && !prompt.includes(guidance)) return { systemPrompt: prompt + "\\n\\n" + guidance }'
  ]
}
