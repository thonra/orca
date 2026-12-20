import { expect, it } from 'vitest'
import { agentSessionRecordFixture } from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { withWorkspaceBrowserTurnContext } from './workspace-browser-turn-context'

it('owes the browser guidance until the same provider launch takes it', async () => {
  let record = agentSessionRecordFixture()
  let recorded = false
  const existing = async () => ({
    text: 'Existing instructions',
    instructionsKey: 'bot-key',
    given: (receipt: { instructionsRecorded: boolean }) => {
      recorded = receipt.instructionsRecorded
    }
  })
  const context = withWorkspaceBrowserTurnContext(() => record, {
    plan: existing,
    launchUpdate: existing
  })
  const planned = await context.launchUpdate?.(record.sessionId, {
    kind: 'message',
    role: 'user',
    blocks: []
  })
  expect(planned?.text).toContain('first use the Orca built-in browser')
  expect(planned?.instructionsKey).toBe('bot-key')

  record = { ...record, lease: { ...record.lease, runtimeFence: 8 } }
  planned?.given({ instructionsRecorded: true })
  expect(recorded).toBe(true)
  const retry = await context.plan(record.sessionId, {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: 'Inspect the fixture.' }]
  })
  expect(retry?.text).toContain('first use the Orca built-in browser')
  retry?.given({ instructionsRecorded: true })
  expect(
    (await context.launchUpdate?.(record.sessionId, { kind: 'message', role: 'user', blocks: [] }))
      ?.text
  ).toBe('Existing instructions')
})
