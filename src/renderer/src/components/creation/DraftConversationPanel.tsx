import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { DraftAgent } from '../../../../shared/text-generation/draft-generation'
import { DraftConversation } from './DraftConversation'
import { DraftConversationToolbar } from './DraftConversationToolbar'
import { useSmartDraftAgent } from './use-smart-draft-agent'
import type { useCreationDraft } from './use-creation-draft'

export function DraftConversationPanel({
  smart,
  onHide,
  onDiscard,
  discardLabel,
  popup = false,
  sendDraft,
  placeholder,
  failureMessage,
  feedback
}: {
  smart: Pick<
    ReturnType<typeof useCreationDraft>,
    | 'source'
    | 'messages'
    | 'pending'
    | 'models'
    | 'setModel'
    | 'failure'
    | 'stale'
    | 'changeSource'
    | 'stop'
  >
  onHide: () => void
  onDiscard?: () => void
  discardLabel?: string
  popup?: boolean
  sendDraft: (agent: DraftAgent, model?: string) => void
  placeholder?: string
  failureMessage: string
  feedback?: ReactNode
}) {
  const t = useTranslate()
  const title = useId()
  const source = useRef<HTMLTextAreaElement>(null)
  const { agent, detected, ensureAgents } = useSmartDraftAgent()
  const model = agent ? smart.models[agent] : undefined

  useEffect(() => {
    void ensureAgents().catch(() => undefined)
    source.current?.focus()
  }, [ensureAgents])

  const send = () => {
    if (agent && !smart.pending && smart.source.trim()) {
      source.current?.focus()
      sendDraft(agent, model)
    }
  }
  const failures = {
    unavailable: t(
      'projectGroupDraft.agentUnavailable',
      'The selected agent is unavailable. Check its setup or choose another agent.'
    ),
    'model-unavailable': t(
      'smartDraft.modelUnavailable',
      'This model is unavailable. Choose another model.'
    ),
    'timed-out': t(
      'projectGroupDraft.timedOut',
      'The agent ran out of time. Try generating the draft again.'
    ),
    canceled: t('projectGroupDraft.canceled', 'Generation was canceled.'),
    failed: failureMessage
  }

  return (
    <aside
      aria-labelledby={title}
      className={cn(
        'min-w-0 space-y-2',
        popup
          ? 'max-h-(--radix-popover-content-available-height) overflow-y-auto p-3 scrollbar-sleek'
          : 'border-border max-sm:order-first max-sm:shrink-0 max-sm:border-b max-sm:pb-3 sm:min-h-0 sm:overflow-y-auto sm:border-s sm:ps-4 scrollbar-sleek'
      )}
    >
      <header className="flex items-center justify-between gap-1">
        <h2 id={title} className="text-sm font-medium">
          {t('projectGroupDraft.open', 'Smart')}
        </h2>
        <div className="flex items-center gap-1">
          {onDiscard && !smart.pending && (smart.messages.length > 0 || smart.source) ? (
            <Button variant="ghost" type="button" size="xs" onClick={onDiscard}>
              {discardLabel ?? t('bots.new.smart.discard', 'Discard draft')}
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            onClick={onHide}
            aria-label={t('projectGroupDraft.close', 'Close')}
          >
            <X aria-hidden />
          </Button>
        </div>
      </header>
      <DraftConversation
        messages={smart.messages}
        source={smart.source}
        pending={smart.pending}
        sourceRef={source}
        placeholder={placeholder}
        onSourceChange={smart.changeSource}
        onSend={send}
      />
      <DraftConversationToolbar
        agent={agent}
        model={model}
        onModelChange={smart.setModel}
        pending={smart.pending}
        canSend={Boolean(agent && smart.source.trim())}
        onStop={smart.stop}
        onSend={send}
        retrying={Boolean(smart.failure)}
      />
      {!agent ? (
        <p role="status" className="text-xs text-muted-foreground">
          {detected === null
            ? t('projectGroupDraft.checkingAgents', 'Checking for agents…')
            : t(
                'projectGroupDraft.noAgent',
                'Install or enable Codex or Claude Code to generate a draft.'
              )}
        </p>
      ) : null}
      {smart.pending ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t('projectGroupDraft.generating', 'Thinking…')}
        </p>
      ) : null}
      {smart.failure ? (
        <p role="alert" className="text-xs text-destructive">
          {failures[smart.failure]}
        </p>
      ) : null}
      {smart.stale ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t('bots.new.smart.keptEdits', 'Kept the edits you made while the agent was replying.')}
        </p>
      ) : null}
      {feedback}
    </aside>
  )
}
