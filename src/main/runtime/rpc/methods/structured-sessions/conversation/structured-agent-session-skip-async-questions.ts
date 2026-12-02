import { SkipAsyncQuestionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/skip-async-questions-params'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { isBotGroupMemberSession } from '../../../../../../shared/bots/bot-group'
import { assertBotGroupOwner } from '../../bot-groups'

export const STRUCTURED_AGENT_SESSION_SKIP_ASYNC_QUESTIONS_METHODS = [
  defineMethod({
    name: 'agentSession.skipAsyncQuestions',
    permission: 'workspace',
    params: SkipAsyncQuestionsParams,
    handler: async (params, ctx) => {
      const groupMember = isBotGroupMemberSession(params.sessionId)
      if (groupMember) {
        assertBotGroupOwner(ctx)
      }
      const host = await requireInstalledStructuredHost(ctx, params.sessionId)
      await host.skipAsyncQuestions(params.sessionId, params.itemId, groupMember)
      return { ok: true as const }
    }
  })
]
