import { z } from 'zod'
import { defineMethod } from '../../core'
import { BrowserTarget } from '../../../../../shared/rpc-contract/rpc-param-primitives'
import { Reload } from '../../../../../shared/rpc-contract/browser/browser-core-params'

export const BROWSER_PAGE_LOAD_METHODS = [
  defineMethod({
    name: 'browser.tabActionSnapshot',
    permission: 'workspace',
    params: z.object({ worktree: z.string().min(1), page: z.string().min(1) }),
    handler: async (params, { runtime, assertAgentBrowserUse }) => {
      const snapshot = await runtime.browserTabActionSnapshot(params)
      assertAgentBrowserUse?.()
      return snapshot
    }
  }),
  defineMethod({
    name: 'browser.reload',
    permission: 'workspace',
    params: Reload,
    handler: async (params, { runtime }) => runtime.browserReload(params)
  }),
  defineMethod({
    name: 'browser.stop',
    permission: 'workspace',
    params: BrowserTarget,
    handler: async (params, { runtime }) => runtime.browserStop(params)
  })
]
