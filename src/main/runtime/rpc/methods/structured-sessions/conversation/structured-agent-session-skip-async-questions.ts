import { SkipAsyncQuestionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/skip-async-questions-params'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { isBotGroupMemberSession } from '../../../../../../shared/bots/bot-group'
import { assertBotGroupOwner } from '../../bot-groups'
import { runtimeBotGroups } from '../../../../../bots/bot-group-runtime'
import { runKeyedSerializedOperation } from '../../../../../../shared/concurrency/keyed-serialized-operations'

export const STRUCTURED_AGENT_SESSION_SKIP_ASYNC_QUESTIONS_METHODS = [
  defineMethod({
    name: 'agentSession.skipAsyncQuestions',
    permission: 'workspace',
    share: 'not-shared',
    params: SkipAsyncQuestionsParams,
    handler: async (params, ctx) => {
      const groupMember = isBotGroupMemberSession(params.sessionId)
      if (groupMember) {
        assertBotGroupOwner(ctx, { humanOnly: true })
      }
      const host = await requireInstalledStructuredHost(ctx, params.sessionId)
      if (groupMember) {
        const groups = runtimeBotGroups(ctx.runtime)
        const room = groups.store.memberOf(params.sessionId)
        if (room) {
          await runKeyedSerializedOperation(groups.queues, room.group.id, async () => {
            if (groups.store.memberOf(params.sessionId)) {
              await host.skipAsyncQuestions(params.sessionId, params.itemId, true)
            }
          })
        }
      } else {
        await host.skipAsyncQuestions(params.sessionId, params.itemId)
      }
      return { ok: true as const }
    }
  })
]
