import { runProcessSync } from '@orca/process-host'
import { expect, it } from 'vitest'
import { getManagedScript as claudeHook } from '../../../claude/hooks/hook-script'
import { getManagedScript as codexHook } from '../../../codex/hooks/definitions/codex-hook-script'

it.skipIf(process.platform === 'win32')(
  'returns model context only from an Orca workspace SessionStart',
  () => {
    for (const script of [
      claudeHook('posix', { decidesPreToolUse: true }),
      claudeHook('posix', { source: 'qwen-code', workspaceBrowserContext: true }),
      codexHook('posix')
    ]) {
      const run = (hookEventName: string, worktree?: string) =>
        runProcessSync({
          program: '/bin/sh',
          args: ['-c', script],
          input: JSON.stringify({ hook_event_name: hookEventName }),
          env: { PATH: '/bin:/usr/bin', ORCA_PANE_KEY: 'pane-fixture', ORCA_WORKTREE_ID: worktree },
          timeoutMs: 5_000
        })
      const started = run('SessionStart', 'worktree-fixture')
      expect(started.code).toBe(0)
      expect(JSON.parse(started.stdout)).toMatchObject({
        hookSpecificOutput: {
          hookEventName: 'SessionStart',
          additionalContext: expect.stringContaining('first use the Orca built-in browser')
        }
      })
      expect(run('SessionStart').stdout).not.toContain('additionalContext')
      expect(run('UserPromptSubmit', 'worktree-fixture').stdout).not.toContain('additionalContext')
    }
  }
)
