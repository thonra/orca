import { browserTabActionSnapshotParams } from '../../../../../shared/browser/workspaces/browser-tab-action-snapshot'
import { assertAgentBrowserUseAllowed } from '../../../../browser/agent-browser-use-permission'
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
      const { review, ...target } = params
      const assertAllowed =
        assertAgentBrowserUse ??
        (() => {
          if (!review) {
            assertAgentBrowserUseAllowed(runtime.getAgentBrowserUseSettings())
          }
        })
      assertAllowed()
      const snapshot = await runtime.browserTabActionSnapshot(target, signal)
      assertAllowed()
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
