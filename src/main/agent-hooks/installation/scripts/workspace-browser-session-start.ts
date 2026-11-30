import { WORKSPACE_BROWSER_GUIDANCE } from '../../../../shared/browser/automation/workspace-browser-guidance'
import { quotePosixShell } from '../../../../shared/shell/launch/shell-argument-quoting'
import { WINDOWS_CLAUDE_SESSION_START_ARG } from '../commands/windows-native-hook-executable'

export const WORKSPACE_BROWSER_SESSION_START_OUTPUT = JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'SessionStart',
    additionalContext: WORKSPACE_BROWSER_GUIDANCE
  }
})
export const WORKSPACE_BROWSER_SESSION_START_ENV = 'ORCA_WORKSPACE_BROWSER_SESSION_START'
export const WORKSPACE_BROWSER_SESSION_START_HEADER = 'x-orca-workspace-browser-context'
export const COPILOT_WORKSPACE_BROWSER_SESSION_START_OUTPUT = JSON.stringify({
  additionalContext: WORKSPACE_BROWSER_GUIDANCE
})
export const COPILOT_WORKSPACE_BROWSER_SESSION_START_ENV =
  'ORCA_COPILOT_WORKSPACE_BROWSER_SESSION_START'
export const ANTIGRAVITY_WORKSPACE_BROWSER_SESSION_START_OUTPUT = JSON.stringify({
  injectSteps: [{ systemMessage: { systemMessage: WORKSPACE_BROWSER_GUIDANCE } }]
})
export const ANTIGRAVITY_WORKSPACE_BROWSER_SESSION_START_ENV =
  'ORCA_ANTIGRAVITY_WORKSPACE_BROWSER_SESSION_START'

export function buildWindowsWorkspaceBrowserSessionStartLines({
  provider = 'claude-compatible',
  printNeutral = true
}: {
  provider?: 'claude-compatible' | 'copilot' | 'antigravity'
  printNeutral?: boolean
} = {}): string[] {
  const copilot = provider === 'copilot'
  const antigravity = provider === 'antigravity'
  const replyEnv = copilot
    ? COPILOT_WORKSPACE_BROWSER_SESSION_START_ENV
    : antigravity
      ? ANTIGRAVITY_WORKSPACE_BROWSER_SESSION_START_ENV
      : WORKSPACE_BROWSER_SESSION_START_ENV
  return [
    ...(provider === 'claude-compatible'
      ? [`if not "%~1"=="${WINDOWS_CLAUDE_SESSION_START_ARG}" goto :neutral_reply`]
      : []),
    'if not defined ORCA_WORKTREE_ID goto :neutral_reply',
    'if not defined ORCA_PANE_KEY goto :neutral_reply',
    'if defined CLAUDE_JOB_DIR goto :neutral_reply',
    'if defined GROK_HOOK_EVENT goto :neutral_reply',
    'if defined DEVIN_PROJECT_DIR goto :neutral_reply',
    `if not defined ${replyEnv} goto :neutral_reply`,
    // cmd expands the JSON after parsing operators, so its text cannot execute a command.
    'setlocal EnableDelayedExpansion',
    ...(copilot
      ? ['if not "!ORCA_COPILOT_HOOK_EVENT!"=="SessionStart" goto :restore_neutral_reply']
      : []),
    `echo(!${replyEnv}!`,
    'endlocal',
    'goto :reply_sent',
    ...(copilot ? [':restore_neutral_reply', 'endlocal'] : []),
    ':neutral_reply',
    ...(printNeutral ? ['echo {}'] : []),
    ':reply_sent'
  ]
}

export function buildWorkspaceBrowserSessionStartLines(action: 'print' | 'set-answer'): string[] {
  const output = quotePosixShell(WORKSPACE_BROWSER_SESSION_START_OUTPUT)
  return [
    'if [ -n "${ORCA_WORKTREE_ID:-}" ] && [ -n "${ORCA_PANE_KEY:-}" ]; then',
    '  case "$payload" in',
    `    *'"hook_event_name":"SessionStart"'*|*'"hook_event_name": "SessionStart"'*) ${action === 'print' ? `printf '%s\\n' ${output}` : `orca_hook_answer=${output}`} ;;`,
    '  esac',
    'fi'
  ]
}
