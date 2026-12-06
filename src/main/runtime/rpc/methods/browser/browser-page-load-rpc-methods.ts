import { browserTabActionSnapshotParams } from '../../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { defineMethod } from '../../core'
import { BrowserTarget } from '../../../../../shared/rpc-contract/rpc-param-primitives'
import { Reload } from '../../../../../shared/rpc-contract/browser/browser-core-params'

export const BROWSER_PAGE_LOAD_METHODS = [
  defineMethod({
    name: 'browser.tabActionSnapshot',
    permission: 'workspace',
    share: 'not-shared',
    params: browserTabActionSnapshotParams,
    handler: async (params, { runtime, assertAgentBrowserUse, signal }) => {
      assertAgentBrowserUse?.()
      const snapshot = await runtime.browserTabActionSnapshot(params, signal)
      assertAgentBrowserUse?.()
      return snapshot
    }
  }),
  defineMethod({
    name: 'browser.reload',
    permission: 'workspace',
    share: 'not-shared',
    params: Reload,
    handler: async (params, { runtime }) => runtime.browserReload(params)
  }),
  defineMethod({
    name: 'browser.stop',
    permission: 'workspace',
    share: 'not-shared',
    params: BrowserTarget,
    handler: async (params, { runtime }) => runtime.browserStop(params)
  })
]
