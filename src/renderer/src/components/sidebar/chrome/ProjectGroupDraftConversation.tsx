import { useEffect, useRef, type RefObject } from 'react'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import {
  PROJECT_GROUP_SOURCE_LIMIT,
  type ProjectGroupDraftMessage
} from '../../../../../shared/project/groups/project-group-draft'

export type ProjectGroupConversationMessage = ProjectGroupDraftMessage & { id: string }

export function ProjectGroupDraftConversation({
  messages,
  source,
  pending,
  sourceRef,
  onSourceChange,
  onSend
}: {
  messages: readonly ProjectGroupConversationMessage[]
  source: string
  pending: boolean
  sourceRef: RefObject<HTMLTextAreaElement | null>
  onSourceChange: (text: string) => void
  onSend: () => void
}) {
  const t = useTranslate()
  const transcript = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const list = transcript.current
    if (list) {
      list.scrollTop = list.scrollHeight
    }
  }, [messages.length])

  return (
    <div className="space-y-2">
      {messages.length ? (
        <div
          ref={transcript}
          role="log"
          aria-label={t('projectGroupDraft.conversation', 'Draft conversation')}
          className="max-h-48 space-y-2 overflow-y-auto scrollbar-sleek"
        >
          {messages.map((message) => (
            <div
              key={message.id}
              className={message.role === 'user' ? 'ms-5 rounded-md bg-muted p-2' : 'me-5 p-2'}
            >
              <p className="text-xs font-medium">
                {message.role === 'user'
                  ? t('projectGroupDraft.you', 'You')
                  : t('projectGroupDraft.assistant', 'Agent')}
              </p>
              <p className="mt-0.5 whitespace-pre-wrap wrap-anywhere text-xs">{message.text}</p>
            </div>
          ))}
        </div>
      ) : null}
      <Textarea
        ref={sourceRef}
        aria-label={t('projectGroupDraft.source', 'Message')}
        rows={messages.length ? 2 : 4}
        maxLength={PROJECT_GROUP_SOURCE_LIMIT}
        placeholder={
          messages.length
            ? t('projectGroupDraft.refine', 'Message…')
            : t('projectGroupDraft.placeholder', 'Goal, task, or ticket details…')
        }
        value={source}
        readOnly={pending}
        onChange={(event) => onSourceChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onSend()
          }
        }}
      />
    </div>
  )
}
