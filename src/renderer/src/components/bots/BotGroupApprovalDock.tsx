import { useTranslate } from '@/i18n/use-translate'
import { useState } from 'react'
import { NativeChatApprovalCard } from '../native-chat/prompts/NativeChatApprovalCard'
import { NativeChatStructuredQuestionCard } from '../native-chat/prompts/NativeChatStructuredQuestionCard'
import { chatApprovalFromJournal } from '../../../../shared/native-chat/input/native-chat-interactive-prompt'
import { sayNativeChatApprovalTranslated } from '../native-chat/prompts/native-chat-interactive-prompt'
import { agentSessionPromptQuestions } from '../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import { useStructuredPromptResponseHold } from '../native-chat/prompts/use-structured-prompt-response-hold'
import type { BotGroupSession } from './BotGroupSessionReader'
import type { BotGroup, BotGroupMessage } from '../../../../shared/bots/bot-group'
import { useBots } from '@/lib/bot-catalog'
import { botTarget, callBotRpc } from '@/lib/bot-hosts'
import { toast } from 'sonner'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import { asyncQuestionSourceScope } from '../../../../shared/native-chat/input/native-chat-ask'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { NativeChatHostAsyncQuestion } from '../native-chat/prompts/NativeChatStructuredAsyncQuestion'
import { botErrorText } from './bot-presentation'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'

export function BotGroupApprovalDock({
  group,
  sessions,
  threadId
}: {
  group: Pick<BotGroup, 'id' | 'hostId' | 'members'>
  sessions: ReadonlyMap<string, BotGroupSession>
  threadId?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const bots = useBots()
  const { members } = group
  // Ids are random per host; the room's members are its own host's bots.
  const memberName = (botId: string): string | undefined =>
    bots.find((bot) => bot.id === botId && bot.hostId === group.hostId)?.name
  const waiting = members.filter((member) => sessions.get(member.sessionId)?.prompts.length)
  const [selected, setSelected] = useState<string | null>(null)
  const member = waiting.find((member) => member.botId === selected) ?? waiting[0]
  const session = member && sessions.get(member.sessionId)
  const target = botTarget(group)
  const asyncSupported =
    useStructuredAgentSessionHostCapabilityState(
      target,
      BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY
    ) === 'supported'
  if (!member || !session) {
    return asyncSupported ? (
      <div className="scrollbar-sleek min-h-0 max-h-[50dvh] overflow-y-auto">
        {members.map(({ botId, sessionId }) => {
          const chat = sessions.get(sessionId)
          if (!chat || !chat.readCurrent) {
            return null
          }
          const bot = bots.find((bot) => bot.id === botId && bot.hostId === group.hostId)
          if (!bot) {
            return null
          }
          const source = {
            kind: 'journal' as const,
            agent: bot.agent,
            sessionId,
            epoch: chat.epoch
          }
          return (
            <NativeChatHostAsyncQuestion
              key={sessionId}
              target={target}
              sessionId={sessionId}
              paneKey={chatPaneKey(sessionId)}
              sourceKey={JSON.stringify([group.hostId, source])}
              sourceScope={asyncQuestionSourceScope(source)}
              session={{ messages: chat.messages, readPhase: 'ready' }}
              submissions={chat.submissions}
              label={
                <div className="mx-auto w-full max-w-3xl shrink-0 px-4 text-xs text-chat-foreground-faint">
                  {bot.name} {t('bots.groups.needsYou', '· Needs you')}
                </div>
              }
              sendAnswer={async (text, itemId) => {
                try {
                  const { message } = await callBotRpc<{ message: BotGroupMessage | null }>(
                    group,
                    'bots.groups.answerAsyncQuestion',
                    {
                      groupId: group.id,
                      threadId,
                      sessionId,
                      itemId,
                      text,
                      messageId: createNonSecureContextUuid()
                    }
                  )
                  const turn = message?.turns[0]
                  if (turn?.error) {
                    toast.error(turn.error)
                    return undefined
                  }
                  return turn?.operationId
                } catch (error) {
                  toast.error(botErrorText(error))
                  return undefined
                }
              }}
            />
          )
        })}
      </div>
    ) : null
  }
  return (
    <div
      className={
        session.prompts[0]?.body.kind === 'question' ? 'flex min-h-0 shrink flex-col' : undefined
      }
    >
      {waiting.length > 1 ? (
        <div className="mx-auto w-full max-w-3xl shrink-0 px-4">
          <Select value={member.botId} onValueChange={setSelected}>
            <SelectTrigger className="h-8 w-fit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {waiting.map((member) => (
                <SelectItem key={member.botId} value={member.botId}>
                  {memberName(member.botId)} {t('bots.groups.needsYou', '· Needs you')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-3xl shrink-0 px-4 text-xs text-chat-foreground-faint">
          {memberName(member.botId)} {t('bots.groups.needsYou', '· Needs you')}
        </div>
      )}
      <Request key={member.sessionId} session={session} />
    </div>
  )
}
function Request({ session }: { session: BotGroupSession }): React.JSX.Element | null {
  const hold = useStructuredPromptResponseHold(session.respond)
  const prompt = session.prompts[0]
  if (!prompt) {
    return null
  }
  const cancel = () => {
    void session.cancel(session.turnId ?? undefined, {
      itemId: prompt.itemId,
      expectedRevision: prompt.revision
    })
  }
  if (prompt.body.kind === 'approval') {
    return (
      <NativeChatApprovalCard
        approval={chatApprovalFromJournal(prompt.body, sayNativeChatApprovalTranslated)}
        onChoose={(optionId) => void hold.respond(prompt, { kind: 'option', optionId })}
        isSubmitting={hold.holds(prompt)}
        onCancel={cancel}
        shouldFocus={false}
      />
    )
  }
  if (prompt.body.kind === 'question') {
    return (
      <NativeChatStructuredQuestionCard
        questions={agentSessionPromptQuestions(prompt.body)}
        onAnswer={(response) => void hold.respond(prompt, response)}
        isSubmitting={hold.holds(prompt)}
        onCancel={cancel}
        shouldFocus={false}
      />
    )
  }
  return null
}
