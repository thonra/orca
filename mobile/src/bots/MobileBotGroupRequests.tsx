import { ScrollView, Text, View } from 'react-native'
import type { ComponentProps } from 'react'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { BotGroup } from '../../../src/shared/bots/bot-group'
import type { PhoneBot } from './host-bots-operations'
import type { MobileBotGroupSession } from './MobileBotGroupTurns'
import { groupStylesSheet } from './mobile-bot-group-styles'
import { useThemedStyles } from '../theme/themed-styles'
import { useRouteCapability } from '../worktree/execution-hosts/use-route-capability'
import { BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY } from '../../../src/shared/bot-runtime-capabilities'
import { formatAskAnswer } from '../../../src/shared/native-chat/input/questions/native-chat-ask-answer'
import { nativeChatAskDismissKey } from '../../../src/shared/native-chat/input/questions/native-chat-ask-dismiss-key'
import { useMobileNativeChatPrompts } from '../session/native-chat/input/prompts/use-mobile-native-chat-prompts'
import { MobileNativeChatAsk } from '../session/native-chat/input/prompts/MobileNativeChatAsk'
import { groupAnswerAsyncQuestion } from './bot-group-operations'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { randomV4Uuid } from '../platform/random-v4-uuid'
import { MobileBotGroupApprovalDock } from './MobileBotGroupApprovalDock'

const NO_HIDDEN_QUESTIONS = new Set<string>()

export function MobileBotGroupRequests({
  group,
  composer,
  connected,
  ...props
}: Omit<ComponentProps<typeof MobileBotGroupAsyncQuestions>, 'group'> & {
  group: BotGroup | undefined
  connected: boolean
  composer: ComponentProps<typeof MobileBotGroupApprovalDock>['composer']
}) {
  return group ? (
    <>
      <MobileBotGroupApprovalDock
        {...{ group, bots: props.bots, sessions: props.sessions, composer }}
      />
      {connected ? <MobileBotGroupAsyncQuestions {...props} group={group} /> : null}
    </>
  ) : null
}

function MobileBotGroupAsyncQuestions(props: {
  group: Pick<BotGroup, 'id' | 'members'>
  bots: readonly Pick<PhoneBot, 'id' | 'name'>[]
  sessions: ReadonlyMap<string, MobileBotGroupSession>
  client: RpcClient
  threadId?: string
  onError: (message: string | null) => void
}) {
  const supported = useRouteCapability(BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY)
  const styles = useThemedStyles(groupStylesSheet)
  const { group, bots, sessions, client, threadId, onError } = props
  if (
    !supported ||
    group.members.some(({ sessionId }) => {
      const session = sessions.get(sessionId)
      return session?.permission || session?.question
    })
  ) {
    return null
  }
  return (
    <ScrollView
      style={styles.asyncQuestions}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
    >
      {group.members.map(({ botId, sessionId }) => {
        const session = sessions.get(sessionId)
        return session ? (
          <MobileBotGroupAsyncQuestion
            key={sessionId}
            {...{ client, session, sessionId, threadId, onError }}
            groupId={group.id}
            memberName={bots.find((bot) => bot.id === botId)?.name}
          />
        ) : null
      })}
    </ScrollView>
  )
}

function MobileBotGroupAsyncQuestion({
  client,
  groupId,
  threadId,
  session,
  sessionId,
  memberName,
  onError
}: {
  client: RpcClient
  groupId: string
  threadId?: string
  session: MobileBotGroupSession
  sessionId: string
  memberName?: string
  onError: (message: string | null) => void
}) {
  const styles = useThemedStyles(groupStylesSheet)
  const t = useMobileTranslation()
  const { messages, status } = session.session
  const { ask, answerPending, newestAsyncQuestionRow } = useMobileNativeChatPrompts({
    enabled: true,
    structured: session,
    status: null,
    messages,
    transcriptLoading: status !== 'ready',
    asyncSourceScope: session.asyncQuestionSourceScope,
    hiddenAsyncIds: NO_HIDDEN_QUESTIONS,
    targeted: true
  })
  if (!ask || !newestAsyncQuestionRow) {
    return null
  }
  const skip = session.asyncQuestionSkip?.save
  return (
    <View>
      <Text style={styles.notice}>
        {memberName} {t('bots.groups.needsYou', '· Needs you')}
      </Text>
      <MobileNativeChatAsk
        key={nativeChatAskDismissKey(ask)}
        prompt={ask}
        answerPending={answerPending}
        answerSendSource={{ submissions: session.submissions, working: session.isWorking }}
        autoFocus={false}
        onAnswer={async (selections, hooks) => {
          try {
            const { message } = groupAnswerAsyncQuestion.interpret(
              await groupAnswerAsyncQuestion.request(client, {
                groupId,
                threadId,
                sessionId,
                itemId: newestAsyncQuestionRow,
                text: formatAskAnswer(ask, selections),
                messageId: randomV4Uuid()
              })
            )
            const turn = message?.turns[0]
            if (turn?.error) {
              onError(turn.error)
              return false
            }
            if (turn) {
              hooks?.onCreated(turn.operationId)
            }
            onError(null)
            return true
          } catch (error) {
            onError(String(error))
            return false
          }
        }}
        onCancel={
          skip
            ? async () => {
                try {
                  await skip(newestAsyncQuestionRow)
                  onError(null)
                  return true
                } catch (error) {
                  onError(String(error))
                  return false
                }
              }
            : undefined
        }
      />
    </View>
  )
}
