import { ArrowUp, Square } from 'lucide-react'
import { NativeChatComposerPrimaryButton } from '@/components/native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { useTranslate } from '@/i18n/use-translate'
import { DraftModelPicker } from './DraftModelPicker'
import type {
  DraftAgent,
  DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'

export function DraftConversationToolbar({
  agent,
  model,
  effort,
  onModelChange,
  onEffortChange,
  pending,
  modelDisabled,
  workspace,
  canSend,
  onSend,
  onStop,
  retrying
}: {
  agent: DraftAgent | undefined
  model: string | undefined
  effort?: string
  onModelChange: (agent: DraftAgent, model?: string) => void
  onEffortChange: (effort?: string) => void
  pending: boolean
  modelDisabled: boolean
  workspace?: DraftWorkspace
  canSend: boolean
  onSend: () => void
  onStop: () => void
  retrying: boolean
}) {
  const t = useTranslate()
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {agent && (
          <DraftModelPicker
            agent={agent}
            model={model}
            effort={effort}
            onModelChange={onModelChange}
            onEffortChange={onEffortChange}
            disabled={pending || modelDisabled}
            workspace={workspace}
          />
        )}
      </div>
      <NativeChatComposerPrimaryButton
        size="compact"
        variant={pending ? 'secondary' : 'default'}
        aria-label={
          pending
            ? t('bots.new.smart.stop', 'Stop')
            : retrying
              ? t('projectGroupDraft.retry', 'Try again')
              : t('projectGroupDraft.send', 'Send')
        }
        disabled={!pending && !canSend}
        onClick={(event) => {
          if (event.detail <= 1) {
            if (pending) {
              onStop()
            } else {
              onSend()
            }
          }
        }}
      >
        {pending ? <Square className="size-3.5 fill-current" /> : <ArrowUp className="size-4" />}
      </NativeChatComposerPrimaryButton>
    </div>
  )
}
