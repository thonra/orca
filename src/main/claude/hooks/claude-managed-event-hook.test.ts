import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getManagedEventHook, getPosixManagedEventHook } from './claude-managed-event-hook'
import { CLAUDE_PRE_TOOL_USE_ANSWER_WAIT_SECONDS } from './claude-hook-decision-script'
import {
  createManagedCommandMatcher,
  removeManagedCommands
} from '../../agent-hooks/installation/commands/managed-hook-command-matching'

const hostPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

describe('Claude PreToolUse hook timeout', () => {
  beforeEach(() => Object.defineProperty(process, 'platform', { value: 'darwin' }))
  afterEach(() => hostPlatform && Object.defineProperty(process, 'platform', hostPlatform))

  // Claude refuses the tool call when the entry times out, so it must outlast the script's wait for Orca.
  it('leaves at least 10 s past the POSIX script wait for Orca to answer', () => {
    const scriptPath = '/home/u/.orca/agent-hooks/claude-hook.sh'

    expect(getManagedEventHook('PreToolUse', scriptPath).timeout).toBeGreaterThanOrEqual(
      CLAUDE_PRE_TOOL_USE_ANSWER_WAIT_SECONDS + 10
    )
    expect(getPosixManagedEventHook('PreToolUse', scriptPath).timeout).toBeGreaterThanOrEqual(
      CLAUDE_PRE_TOOL_USE_ANSWER_WAIT_SECONDS + 10
    )
  })
})

it('removes updated Windows startup hooks without treating adjacent user commands as managed', () => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  try {
    const plainPath = 'C:\\Users\\user\\.orca\\agent-hooks\\claude-hook.cmd'
    const spacedPath = 'C:\\Users\\My Name\\.orca\\agent-hooks\\claude-hook.cmd'
    const exePath = 'C:\\Users\\My Name\\.orca\\agent-hooks\\orca-agent-hook.exe'
    const managed = createManagedCommandMatcher('claude-hook.cmd')
    const user = {
      type: 'command' as const,
      command: 'C:/Users/user/claude-hook.cmd session-start'
    }
    const hooks = [
      getManagedEventHook('SessionStart', plainPath),
      getManagedEventHook('SessionStart', spacedPath),
      getManagedEventHook('SessionStart', spacedPath, undefined, exePath, { execForm: true }),
      user
    ]
    expect(removeManagedCommands([{ hooks }], managed)).toEqual([{ hooks: [user] }])
  } finally {
    if (hostPlatform) {
      Object.defineProperty(process, 'platform', hostPlatform)
    }
  }
})
