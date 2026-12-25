import { ScrollView, Text, View } from 'react-native'
import { useCallback, useSyncExternalStore, type ComponentProps } from 'react'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { BotGroup } from '../../../src/shared/bots/bot-group'
import type { PhoneBot } from './core/host-bots-operations'
import type { MobileBotGroupSession, RoomSessionUpdates } from './MobileBotGroupReader'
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
        {...{ group, bots: props.bots, sessions: props.prompts, composer }}
      />
      {connected ? <MobileBotGroupAsyncQuestions {...props} group={group} /> : null}
    </>
  ) : null
}

function MobileBotGroupAsyncQuestions(props: {
  group: Pick<BotGroup, 'id' | 'members'>
  bots: readonly Pick<PhoneBot, 'id' | 'name'>[]
  prompts: ReadonlyMap<string, MobileBotGroupSession>
  updates: RoomSessionUpdates
  client: RpcClient
  threadId?: string
  onError: (message: string | null) => void
}) {
  const supported = useRouteCapability(BOTS_GROUP_ASYNC_QUESTIONS_RUNTIME_CAPABILITY)
  const styles = useThemedStyles(groupStylesSheet)
  const { group, bots, prompts, updates, client, threadId, onError } = props
  if (!supported || group.members.some(({ sessionId }) => prompts.has(sessionId))) {
    return null
  }
  return (
    <ScrollView
      style={styles.asyncQuestions}
      nestedScrollEnabled
      keyboardShouldPersistTaps="handled"
    >
      {group.members.map(({ botId, sessionId }) => (
        <MobileBotGroupMemberAsyncQuestion
          key={sessionId}
          {...{ updates, client, sessionId, threadId, onError }}
          groupId={group.id}
          memberName={bots.find((bot) => bot.id === botId)?.name}
        />
      ))}
    </ScrollView>
  )
}

function MobileBotGroupMemberAsyncQuestion({
  updates,
  ...props
}: Omit<ComponentProps<typeof MobileBotGroupAsyncQuestion>, 'session'> & {
  updates: RoomSessionUpdates
}) {
  const { sessionId } = props
  const subscribe = useCallback(
    (notify: () => void) => updates.subscribeKey(sessionId, notify),
    [updates, sessionId]
  )
  const read = () => updates.read(sessionId)
  const session = useSyncExternalStore(subscribe, read, read)
  return session ? <MobileBotGroupAsyncQuestion {...props} session={session} /> : null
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
