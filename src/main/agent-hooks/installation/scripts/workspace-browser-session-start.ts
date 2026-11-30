import { WORKSPACE_BROWSER_GUIDANCE } from '../../../../shared/browser/automation/workspace-browser-guidance'
import { quotePosixShell } from '../../../../shared/shell/launch/shell-argument-quoting'

const sessionStartOutput = JSON.stringify({
  hookSpecificOutput: {
    hookEventName: 'SessionStart',
    additionalContext: WORKSPACE_BROWSER_GUIDANCE
  }
})

export function buildWorkspaceBrowserSessionStartLines(action: 'print' | 'set-answer'): string[] {
  const output = quotePosixShell(sessionStartOutput)
  return [
    'if [ -n "${ORCA_WORKTREE_ID:-}" ] && [ -n "${ORCA_PANE_KEY:-}" ]; then',
    '  case "$payload" in',
    `    *'"hook_event_name":"SessionStart"'*|*'"hook_event_name": "SessionStart"'*) ${action === 'print' ? `printf '%s\\n' ${output}` : `orca_hook_answer=${output}`} ;;`,
    '  esac',
    'fi'
  ]
}
