import {
  WorktreeAutoNameParams,
  WorktreeAutoNameWaitParams
} from '../../../../../shared/rpc-contract/workspaces/worktree-params'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import {
  firstWorkDismissDeps,
  firstWorkRenameDeps,
  firstWorkRetryDeps
} from '../../../../agent-hooks/first-work/first-work-rename-runtime'
import {
  getFirstWorkRetryAvailability,
  retryFirstWorkRename
} from '../../../../agent-hooks/first-work/first-work-rename-retry'
import { dismissFirstWorkRename } from '../../../../agent-hooks/first-work/first-work-rename-dismiss'
import { waitForFirstWorkAttempt } from '../../../../agent-hooks/first-work/first-work-rename-attempts'
import { AUTO_NAME_RPC_METHODS } from '../../../../../shared/worktree/branch-auto-rename-attempt'
import { defineMethod } from '../../core'
import { isAgentRpcCaller } from '../../callers/rpc-caller-identity'
import {
  TAB_NAMING_SUGGEST_RPC,
  tabNamingRequestSchema
} from '../../../../../shared/text-generation/tab-naming-contract'

// A paired client's Try again and Dismiss: the same local actions, run against this host's store.
export const WORKTREE_AUTO_NAME_METHODS = [
  defineMethod({
    name: TAB_NAMING_SUGGEST_RPC,
    permission: 'workspace',
    share: 'not-shared',
    params: tabNamingRequestSchema,
    handler: async ({ sources }, { caller, runtime, signal }) => {
      if (!caller || isAgentRpcCaller(caller)) {
        throw new Error('Tab naming requires an interactive Orca client')
      }
      const { suggestTabNames } =
        await import('../../../../text-generation/requests/tab-naming-generation')
      return suggestTabNames(
        sources,
        runtime.requireStore().getSettings(),
        runtime.getCommitMessageAgentEnvironmentResolvers(),
        signal
      )
    }
  }),
  defineMethod({
    name: AUTO_NAME_RPC_METHODS.availability,
    permission: 'workspace',
    share: 'not-shared',
    params: WorktreeAutoNameParams,
    handler: (params, { runtime }) =>
      getFirstWorkRetryAvailability(
        params.worktreeId,
        LOCAL_EXECUTION_HOST_ID,
        firstWorkRenameDeps(runtime.requireStore(), runtime)
      )
  }),
  defineMethod({
    name: AUTO_NAME_RPC_METHODS.retry,
    permission: 'workspace',
    share: 'not-shared',
    params: WorktreeAutoNameParams,
    handler: (params, { runtime }) =>
      retryFirstWorkRename(params.worktreeId, firstWorkRetryDeps(runtime.requireStore(), runtime))
  }),
  defineMethod({
    name: AUTO_NAME_RPC_METHODS.dismiss,
    permission: 'workspace',
    share: 'not-shared',
    params: WorktreeAutoNameParams,
    handler: async (params, { runtime }) =>
      dismissFirstWorkRename(
        params.worktreeId,
        firstWorkDismissDeps(runtime.requireStore(), runtime)
      )
  }),
  defineMethod({
    name: AUTO_NAME_RPC_METHODS.wait,
    permission: 'workspace',
    share: 'not-shared',
    params: WorktreeAutoNameWaitParams,
    handler: async (params) =>
      (await waitForFirstWorkAttempt(params.worktreeId, params.attemptId)) ?? null
  })
]
