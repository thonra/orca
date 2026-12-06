import { useRef } from 'react'
import { NativeChatStructuredPromptCard } from '@/components/native-chat/prompts/NativeChatStructuredPromptCard'
import { useStructuredPromptResponseHold } from '@/components/native-chat/prompts/use-structured-prompt-response-hold'
import { respondToStructuredAgentSessionPrompt } from '@/components/native-chat/prompts/structured-agent-session-prompt-response'
import { useStructuredAgentSessionTransport } from '@/components/native-chat/session/structured/use-structured-agent-session-transport'
import { pendingStructuredSessionPrompts } from '../../../../shared/agent-session/view/structured-agent-session-message-projection'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const LOCAL_TARGET: RuntimeClientTarget = { kind: 'local' }

export function DraftWorkspaceApproval({
  sessionId,
  onStop
}: {
  sessionId: string
  onStop: () => void
}) {
  const { state, admit } = useStructuredAgentSessionTransport({
    sessionId,
    target: LOCAL_TARGET,
    isVisible: true,
    readable: true,
    enabled: true
  })
  const [prompt = null] = pendingStructuredSessionPrompts({
    journalItems: state.items,
    actionablePromptIds: state.actionablePromptIds,
    currentRequests: state.currentRequests
  })
  const response = useStructuredPromptResponseHold((item, answer) =>
    respondToStructuredAgentSessionPrompt({ item, response: answer, action: admit() })
  )
  const answer = useRef<HTMLTextAreaElement>(null)
  return (
    <NativeChatStructuredPromptCard
      key={prompt?.itemId}
      prompt={prompt}
      promptResponse={response}
      onCancel={onStop}
      shouldFocus={prompt !== null}
      answerInputRef={answer}
    />
  )
}
