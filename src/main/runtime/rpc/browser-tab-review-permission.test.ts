// A person may organize their own tabs while agents stay out of the browser.
import { beforeEach, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../orca-runtime'
import type { RpcCallerIdentity } from './callers/rpc-caller-identity'
import { RpcDispatcher } from './dispatcher'
import { BROWSER_PAGE_LOAD_METHODS } from './methods/browser/browser-page-load-rpc-methods'

const PERSON: RpcCallerIdentity = { kind: 'desktop' }
const PAIRED_PERSON: RpcCallerIdentity = { kind: 'paired-device', deviceId: 'laptop' }
const AGENT: RpcCallerIdentity = { kind: 'local-cli' }
const REMOTE_AGENT: RpcCallerIdentity = { kind: 'paired-device', deviceId: 'cli', agent: true }

let agentBrowserUseEnabled: boolean
let dispatcher: RpcDispatcher

async function read(caller: RpcCallerIdentity, review?: true): Promise<string> {
  const reply = await dispatcher.dispatch(
    {
      id: 'fixture',
      authToken: '',
      method: 'browser.tabActionSnapshot',
      params: { page: 'page', ...(review ? { review } : {}) }
    },
    { caller }
  )
  return reply.ok ? 'read' : reply.error.code
}

beforeEach(() => {
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getAgentBrowserUseSettings').mockImplementation(() => ({
    agentBrowserUseEnabled
  }))
  vi.spyOn(runtime, 'browserTabActionSnapshot').mockResolvedValue({ status: 'unloaded' })
  dispatcher = new RpcDispatcher({ runtime, methods: BROWSER_PAGE_LOAD_METHODS })
})

it('reads pages for a person reviewing their tabs, never for an agent or a model', async () => {
  agentBrowserUseEnabled = false
  expect(await read(PERSON, true)).toBe('read')
  expect(await read(PAIRED_PERSON, true)).toBe('read')
  // Tab naming sends the text to a model, so it does not claim a review.
  expect(await read(PERSON)).toBe('agent_browser_use_disabled')
  expect(await read(AGENT, true)).toBe('agent_browser_use_disabled')
  expect(await read(REMOTE_AGENT, true)).toBe('agent_browser_use_disabled')
})

it('keeps every reader working once agents are allowed', async () => {
  agentBrowserUseEnabled = true
  for (const caller of [PERSON, AGENT, REMOTE_AGENT]) {
    expect(await read(caller)).toBe('read')
  }
})
