import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { defaultAgentChatLabel } from '../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import type { BrowserTabCreateRequest as BrowserTabRendererRequest } from '../../../../shared/browser/workspaces/browser-tab-create-request'
import { agentSessionRecordShownName } from '../../agent-session/records/agent-session-record-shown-name'
import { getActiveRpcAgentSessionId } from '../../rpc/callers/active-call'

export function readBrowserTabAgentSession(): BrowserTabRendererRequest['agentSession'] {
  const id = getActiveRpcAgentSessionId()
  const store = id ? getStructuredAgentSessionHost()?.deps.store : undefined
  const session = id && store?.getConversation(id)
  if (!store || !session) {
    return undefined
  }
  return {
    id: session.sessionId,
    title: agentSessionRecordShownName(store, session) ?? defaultAgentChatLabel(session.provider)
  }
}
