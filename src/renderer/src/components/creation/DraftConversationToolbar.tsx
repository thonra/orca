import { ArrowUp, Shield, Square } from 'lucide-react'
import { NativeChatComposerPrimaryButton } from '@/components/native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { useTranslate } from '@/i18n/use-translate'
import { DraftModelPicker } from './DraftModelPicker'
import type { DraftAgent } from '../../../../shared/text-generation/draft-generation'

export function DraftConversationToolbar({
  agent,
  model,
  onModelChange,
  pending,
  canSend,
  onSend,
  onStop,
  retrying
}: {
  agent: DraftAgent | undefined
  model: string | undefined
  onModelChange: (agent: DraftAgent, model?: string) => void
  pending: boolean
  canSend: boolean
  onSend: () => void
  onStop: () => void
  retrying: boolean
}) {
  const t = useTranslate()
  const permission = t('smartDraft.permission', 'Draft only')
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {agent && (
          <DraftModelPicker
            agent={agent}
            model={model}
            onModelChange={onModelChange}
            disabled={pending}
          />
        )}
        <span
          className="flex shrink-0 items-center gap-1 px-1.5 text-xs text-muted-foreground"
          aria-label={t('smartDraft.permissionDetail', 'Draft only. Workspace tools are off.')}
        >
          <Shield className="size-3.5" aria-hidden />
          {permission}
        </span>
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
