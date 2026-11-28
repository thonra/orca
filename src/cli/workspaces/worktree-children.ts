import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import {
  getRequiredWorktreeSelector,
  resolveCurrentWorktreeSelector
} from '../workspace-selection/workspace-selector'
import { hasStructuredSessionMarker } from '../../shared/agent-launch/environment/structured-session-marker'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { readOrchestrationCompatibilityEvidence } from '../../shared/orchestration/orchestration-compatibility-evidence'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import type { WorkspaceChildWorktreeList } from '../../shared/worktree/catalog/workspace-child-worktrees'

function hasCallerWorkspace(): boolean {
  if (hasStructuredSessionMarker() || readInjectedAgentSessionId()) {
    return true
  }
  const evidence = readOrchestrationCompatibilityEvidence(process.env)
  return Boolean(evidence?.terminalHandle && evidence.paneKey && evidence.launchToken)
}

export const runWorktreeChildren: CommandHandler = async ({ flags, client, cwd, json }) => {
  let worktree: string | undefined
  if (flags.has('worktree')) {
    worktree = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
  } else if (client.isRemote || !hasCallerWorkspace()) {
    worktree = await resolveCurrentWorktreeSelector(cwd, client, 'current')
  }
  const result = await client.call<WorkspaceChildWorktreeList>('worktree.children', { worktree })
  printResult(result, json, formatWorktreeChildren)
}

function formatWorktreeChildren(list: WorkspaceChildWorktreeList): string {
  const children = list.worktrees.map(({ name, project, executionHostId, path, selector }) =>
    [name, project, executionHostId, path, selector]
      .map((field) => escapeTerminalControlCharacters(field, true))
      .join('  ')
  )
  if (list.status === 'unavailable') {
    return 'Direct child worktrees could not be read.'
  }
  if (list.status === 'partial') {
    return ['Some direct child worktrees could not be verified.', ...children].join('\n')
  }
  return children.length > 0
    ? children.join('\n')
    : 'No direct child worktrees in this Orca environment.'
}
