import { ArrowUp, Square } from 'lucide-react'
import { NativeChatComposerPrimaryButton } from '@/components/native-chat/composer/controls/NativeChatComposerPrimaryButton'
import { useTranslate } from '@/i18n/use-translate'
import { NativeChatPermissionModePicker } from '@/components/native-chat/session/options/controls/NativeChatPermissionModePicker'
import { DraftModelPicker } from './DraftModelPicker'
import type {
  DraftAgent,
  DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'

export function DraftConversationToolbar({
  agent,
  model,
  onModelChange,
  pending,
  permission,
  workspaceUnavailable,
  workspace,
  onPermissionChange,
  allowWorkspace,
  canSend,
  onSend,
  onStop,
  retrying
}: {
  agent: DraftAgent | undefined
  model: string | undefined
  onModelChange: (agent: DraftAgent, model?: string) => void
  pending: boolean
  permission: 'draft-only' | 'ask'
  workspaceUnavailable?: string
  workspace?: DraftWorkspace
  onPermissionChange: (next: 'draft-only' | 'ask') => void
  allowWorkspace: boolean
  canSend: boolean
  onSend: () => void
  onStop: () => void
  retrying: boolean
}) {
  const t = useTranslate()
  const draftOnly = t('smartDraft.permission', 'Draft only')
  return (
    <div className="flex min-w-0 items-center justify-between gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {agent && (
          <DraftModelPicker
            agent={agent}
            model={model}
            onModelChange={onModelChange}
            disabled={pending || (permission === 'ask' && !workspace)}
            workspace={permission === 'ask' ? workspace : undefined}
          />
        )}
        {agent && allowWorkspace ? (
          <NativeChatPermissionModePicker
            current={permission === 'ask' ? 'ask' : undefined}
            modes={workspaceUnavailable ? [] : ['ask']}
            disabled={pending}
            agent={agent}
            onSelect={() => onPermissionChange('ask')}
            inherit={{
              label: draftOnly,
              description:
                workspaceUnavailable ??
                t('smartDraft.workspaceToolsOff', 'Workspace tools are off.'),
              onSelect: () => onPermissionChange('draft-only')
            }}
          />
        ) : null}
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
