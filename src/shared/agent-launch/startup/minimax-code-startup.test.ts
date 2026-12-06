import { describe, expect, it } from 'vitest'
import { withWorkspaceBrowserGuidance } from '../../browser/automation/workspace-browser-guidance'
import { buildAgentStartupPlan } from './tui-agent-startup'
import { quoteStartupArg } from './tui-agent-startup-shell'

describe('MiniMax Code prompt delivery', () => {
  it.each([
    ['posix', `mcode '--' 'Fix Bob'"'"'s parser & "$HOME"'`],
    ['powershell', `mcode '--' 'Fix Bob''s parser & "$HOME"'`],
    ['cmd', `mcode "--" "Fix Bob's parser & ""$HOME"""`]
  ] as const)('quotes a single-line prompt for %s', (shell, command) => {
    const prompt = `Fix Bob's parser & "$HOME"`
    const plan = buildAgentStartupPlan({
      agent: 'minimax-code',
      prompt,
      cmdOverrides: {},
      platform: shell === 'posix' ? 'linux' : 'win32',
      shell
    })
    expect(plan?.launchCommand).toBe(
      command.replace(quoteStartupArg(prompt, shell), () =>
        quoteStartupArg(withWorkspaceBrowserGuidance(prompt), shell)
      )
    )
    expect(plan?.followupPrompt).toBeNull()
  })

  it.each(['first line\nsecond line', 'first line\r\nsecond line', 'first line\rsecond line'])(
    'preserves a cmd multiline prompt for post-start delivery: %j',
    (prompt) => {
      const plan = buildAgentStartupPlan({
        agent: 'minimax-code',
        prompt,
        cmdOverrides: {},
        platform: 'win32',
        shell: 'cmd'
      })
      expect(plan?.launchCommand).toBe('mcode')
      expect(plan?.followupPrompt).toBe(withWorkspaceBrowserGuidance(prompt))
    }
  )

  it.each([
    ['posix', "mcode '--' 'first line\nsecond line'"],
    ['powershell', 'mcode \'--\' "first line`nsecond line"']
  ] as const)('keeps multiline argv delivery for %s', (shell, command) => {
    const prompt = 'first line\nsecond line'
    const plan = buildAgentStartupPlan({
      agent: 'minimax-code',
      prompt,
      cmdOverrides: {},
      platform: shell === 'posix' ? 'linux' : 'win32',
      shell
    })
    expect(plan?.launchCommand).toBe(
      command.replace(quoteStartupArg(prompt, shell), () =>
        quoteStartupArg(withWorkspaceBrowserGuidance(prompt), shell)
      )
    )
    expect(plan?.followupPrompt).toBeNull()
  })
})
