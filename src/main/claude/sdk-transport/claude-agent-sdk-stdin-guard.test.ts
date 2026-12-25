import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { expect, it } from 'vitest'
import type { AgentJournalMessageItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
import { createProjectGroup } from '../../../shared/project/groups/project-groups'
import { botProjectGroupTurnScope } from '../../bots/bot-project-group-turn-scope'
import type { ClaudeSession } from '../structured/claude-structured-session-state'
import { dispatchClaudeTurn } from '../structured/dispatch/claude-structured-dispatch'
import { guardClaudeSdkStdin } from './claude-agent-sdk-stdin-guard'
import { createClaudeUserMessageQueue } from './claude-agent-sdk-user-message-queue'

it('rechecks scope and cancellation on the real Claude SDK stdin write stack', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'orca-claude-sdk-scope-'))
  const fixture = join(process.cwd(), 'tests/e2e/fixtures/structured-claude-stub.cjs')
  const providerSessionId = randomUUID()
  const inbox = createClaudeUserMessageQueue()
  const atStdin: { groupId: string; content: unknown }[] = []
  let groupId = 'a'
  let afterQueueYield: (() => void) | undefined
  let childClosed: Promise<void> | undefined
  const sdk = query({
    prompt: (async function* () {
      for await (const frame of inbox.messages) {
        const change = afterQueueYield
        afterQueueYield = undefined
        if (change) {
          queueMicrotask(change)
        }
        yield frame
      }
    })(),
    options: {
      cwd: folder,
      pathToClaudeCodeExecutable: process.execPath,
      sessionId: providerSessionId,
      env: { CLAUDE_CONFIG_DIR: folder, PATH: process.env.PATH },
      spawnClaudeCodeProcess: ({ args, env }) => {
        const child = spawn(process.execPath, [fixture, join(folder, 'child.jsonl'), ...args], {
          cwd: folder,
          env,
          stdio: ['pipe', 'pipe', 'pipe']
        })
        childClosed = new Promise((resolve) => {
          child.once('close', () => resolve())
        })
        // Observe the physical child sink after the production guard.
        guardClaudeSdkStdin(child.stdin, (line) => {
          const frame = JSON.parse(line)
          if (frame.type === 'user') {
            atStdin.push({ groupId, content: frame.message.content })
          }
          return line
        })
        guardClaudeSdkStdin(child.stdin, inbox.prepareSdkWrite)
        return child
      }
    }
  })
  const reading = (async () => {
    for await (const _frame of sdk) {
      // Drive the real SDK's iterator and input pump.
    }
  })()
  const groups = ['a', 'b'].map((id) =>
    createProjectGroup({ creationId: id, name: id, createdFrom: 'manual', tabOrder: 0 })
  )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: dispatch reads only the queue and waiter bookkeeping on this path.
  const session = {
    dispatchSequence: 0,
    dispatchWaiters: [],
    retiredDispatchWaiters: [],
    providerSessionId,
    connection: { send: inbox.push }
  } as unknown as ClaudeSession
  const send = (text: string, signal?: AbortSignal) => {
    const body: AgentJournalMessageItem = {
      kind: 'message',
      role: 'user',
      blocks: [{ type: 'text', text }]
    }
    return dispatchClaudeTurn(
      session,
      {
        body,
        signal,
        prepareHostContext: () =>
          botProjectGroupTurnScope({
            store: {
              getRepos: () => [],
              getProjectGroups: () => groups,
              getProjectGroup: (id) => groups.find((group) => group.id === id),
              getProjectHostSetups: () => []
            },
            currentBot: () => ({ chatSessionId: 'chat', projectGroupScope: { groupId } }),
            sessionId: 'chat',
            message: body,
            listChildren: async () => ({
              worktrees: [],
              coverage: 'current-store',
              status: 'complete'
            }),
            catalogRevision: () => 0
          })
      },
      async () => ({ steers: false })
    )
  }
  try {
    const original = '/scope-probe owner arguments'
    afterQueueYield = () => {
      groupId = 'b'
    }
    await send(original)
    const stop = new Error('Stopped after the queue handed the message to the SDK')
    const abort = new AbortController()
    afterQueueYield = () => abort.abort(stop)
    await expect(send('Cancelled before child write', abort.signal)).rejects.toBe(stop)
    await send('The next send sees B')
    expect(atStdin).toHaveLength(2)
    expect(atStdin[0]).toMatchObject({
      groupId: 'b',
      content: [
        { type: 'document', source: { data: expect.stringContaining('"status":"unavailable"') } },
        { type: 'text', text: original }
      ]
    })
    expect(JSON.stringify(atStdin[0]?.content)).not.toContain('"group"')
    expect(atStdin[1]).toMatchObject({
      groupId: 'b',
      content: [
        { type: 'document', source: { data: expect.stringContaining('"id":"b"') } },
        { type: 'text', text: 'The next send sees B' }
      ]
    })
  } finally {
    inbox.end()
    sdk.close()
    await reading.catch(() => {})
    await childClosed
    await rm(folder, { recursive: true, force: true })
  }
})
