import { expect, it, vi } from 'vitest'
import { AgentHookServer } from '../../../agent-hook-server'
import { buildBody } from '../../server.test-fixtures'

vi.mock('electron', () => ({ app: { getPath: () => process.cwd() } }))

it('only returns browser context to a live workspace SessionStart hook that opts in', async () => {
  const server = new AgentHookServer()
  await server.start({ env: 'production' })
  try {
    const env = server.buildPtyEnv()
    function post(event: string, workspace?: string, requestContext = true) {
      const body = buildBody(
        { hook_event_name: event, session_id: 'session-1' },
        { worktreeId: workspace }
      )
      return fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/codex`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Connection: 'close',
          'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN,
          ...(requestContext ? { 'X-Orca-Workspace-Browser-Context': '1' } : {})
        },
        body: new URLSearchParams({
          ...body,
          worktreeId: body.worktreeId ?? '',
          payload: JSON.stringify(body.payload)
        })
      })
    }

    const start = await post('SessionStart', 'wt-1')
    expect(start.status).toBe(200)
    expect(await start.json()).toMatchObject({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: expect.stringContaining('first use the Orca built-in browser')
      }
    })
    expect((await post('SessionStart', 'wt-1', false)).status).toBe(204)
    expect((await post('UserPromptSubmit', 'wt-1')).status).toBe(204)
    expect((await post('SessionStart')).status).toBe(204)
  } finally {
    server.stop()
  }
})
