import { runWithActiveRpcCaller } from '../callers/active-call'
import type { RpcContext } from '../core'

/** A streamed browser action carries the same live permission check as a unary action. */
export function runScopedStreamingHandler<T>(
  context: RpcContext,
  run: (context: RpcContext) => T
): T {
  return context.assertAgentBrowserUse
    ? runWithActiveRpcCaller(
        context.caller,
        () => run(context),
        undefined,
        undefined,
        false,
        undefined,
        context.assertAgentBrowserUse
      )
    : run(context)
}
