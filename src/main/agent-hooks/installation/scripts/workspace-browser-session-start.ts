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

export function buildWindowsWorkspaceBrowserSessionStartLines(): string[] {
  return [
    `if not "%~1"=="${WINDOWS_CLAUDE_SESSION_START_ARG}" goto :neutral_reply`,
    'if not defined ORCA_WORKTREE_ID goto :neutral_reply',
    'if not defined ORCA_PANE_KEY goto :neutral_reply',
    'if defined CLAUDE_JOB_DIR goto :neutral_reply',
    'if defined GROK_HOOK_EVENT goto :neutral_reply',
    'if defined DEVIN_PROJECT_DIR goto :neutral_reply',
    `if not defined ${WORKSPACE_BROWSER_SESSION_START_ENV} goto :neutral_reply`,
    // cmd expands the JSON after parsing operators, so its text cannot execute a command.
    'setlocal EnableDelayedExpansion',
    `echo(!${WORKSPACE_BROWSER_SESSION_START_ENV}!`,
    'endlocal',
    'goto :reply_sent',
    ':neutral_reply',
    'echo {}',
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
