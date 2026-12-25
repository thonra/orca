import { expect, it, onTestFinished } from 'vitest'
import { workspaceSessionTurnContext } from '../runtime/agent-session/installation/workspace-session-turn-context'
import { createBotContextRig } from './bot-context-rig.test-fixture'

const NEW_SOUL = '# Pip\n\nInclude the deploy SHA in every update.\n'
const REPORT = {
  internal: true,
  from: { kind: 'agent', senders: [], orchestration: null }
} as const

it.each([
  ['a person', undefined],
  ['a worker report', REPORT]
])('tells a bot again what a send from %s told, when that send never ran', async (_from, sent) => {
  const chat = await createBotContextRig({
    soul: '# Pip\n\nKeep status updates to three lines.\n',
    memory: '- 2026-11-01 canary runs on Tuesdays\n',
    around: (turnContext, getRecord) =>
      workspaceSessionTurnContext(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: composing the turn context reads only these ports.
        {
          turnContext,
          listWorkspaceChildWorktrees: async () => ({
            coverage: 'current-store',
            status: 'complete',
            worktrees: []
          })
        } as unknown as Parameters<typeof workspaceSessionTurnContext>[0],
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: composing the turn context only reads records.
        { getRecord } as unknown as Parameters<typeof workspaceSessionTurnContext>[1]
      )
  })
  onTestFinished(() => chat.rig.dispose())
  await chat.send()
  chat.write('SOUL.md', NEW_SOUL)

  expect(await chat.send('withdrawn', sent)).toContain(NEW_SOUL.trim())
  expect(await chat.send('ran', sent)).toContain(NEW_SOUL.trim())
  expect(await chat.send('ran', sent)).not.toContain(NEW_SOUL.trim())
})
