import { expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../orca-runtime'
import type { RpcCallerIdentity } from './callers/rpc-caller-identity'
import { rpcCallContext } from './rpc-call-context'
import { SettingsUpdate } from '../../../shared/rpc-contract/client-ui/client-settings-params'
import { runPermissionCheckedBrowserSteps } from '../../orcad/browser-providers/chromium/external-chromium-permission-checked-steps'
import { assertAgentBrowserUseAllowed } from '../../browser/agent-browser-use-permission'
import { assertActiveRpcAgentBrowserUse, runWithActiveRpcCaller } from './callers/active-call'

it('rechecks browser authorization on the same caller and page, preserving manual browsing', () => {
  const settings = { agentBrowserUseEnabled: true }
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getAgentBrowserUseSettings').mockReturnValue(settings)
  const agent: RpcCallerIdentity = { kind: 'local-cli' }
  const page = { page: 'existing-page' }
  const call = (method: string, caller: RpcCallerIdentity = agent) =>
    rpcCallContext(
      runtime,
      { id: 'fixture', authToken: '', method, params: page },
      { caller },
      undefined,
      undefined,
      page
    )

  expect(() => call('browser.snapshot')).not.toThrow()
  const queued = call('browser.snapshot').assertAgentBrowserUse
  expect(queued).toBeTypeOf('function')
  settings.agentBrowserUseEnabled = false
  expect(queued).toThrow('Agent browser use is turned off on this Orca host.')
  expect(() => call('browser.snapshot')).toThrow(
    'Agent browser use is turned off on this Orca host.'
  )
  expect(() => call('browser.goto')).toThrow('Agent browser use is turned off on this Orca host.')
  expect(() => call('browser.goto', { kind: 'desktop' })).not.toThrow()
  expect(() => call('browser.goto', { kind: 'paired-device', deviceId: 'phone' })).not.toThrow()
  expect(() =>
    call('browser.goto', { kind: 'paired-device', deviceId: 'cli', agent: true })
  ).toThrow('Agent browser use is turned off on this Orca host.')
  expect(() => call('terminal.list')).not.toThrow()
  expect(SettingsUpdate.safeParse({ agentBrowserUseEnabled: true }).success).toBe(false)
  settings.agentBrowserUseEnabled = true
  expect(() => call('browser.snapshot')).not.toThrow()
})

it('stops later headless batch steps after browser permission is revoked', async () => {
  const settings = { agentBrowserUseEnabled: true }
  const executed: string[][] = []
  const run = async (command: readonly string[]) => {
    assertActiveRpcAgentBrowserUse()
    executed.push([...command])
    settings.agentBrowserUseEnabled = false
  }
  await expect(
    runWithActiveRpcCaller(
      { kind: 'local-cli' },
      () => runPermissionCheckedBrowserSteps({ run }, [['snapshot'], ['click', '@e1']], false),
      undefined,
      undefined,
      false,
      undefined,
      () => assertAgentBrowserUseAllowed(settings)
    )
  ).rejects.toMatchObject({ code: 'agent_browser_use_disabled' })
  expect(executed).toEqual([['snapshot']])
})
