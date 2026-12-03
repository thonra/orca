import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { DraftGenerationSelection } from '../../../../shared/text-generation/draft-generation'
import { DraftConversation } from './DraftConversation'
import { DraftConversationToolbar } from './DraftConversationToolbar'
import { useSmartDraftAgent } from './use-smart-draft-agent'
import { DraftContextPicker } from './DraftContextPicker'
import { useSmartDraftSelection } from './use-smart-draft-selection'
import { DraftWorkspaceApproval } from './DraftWorkspaceApproval'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { useCreationDraft } from './use-creation-draft'

export function DraftConversationPanel({
  smart,
  onHide,
  onDiscard,
  discardLabel,
  popup = false,
  groupLayout = false,
  sendDraft,
  placeholder,
  failureMessage,
  feedback,
  targetHost,
  targetKey = targetHost,
  workspaceTools = true
}: {
  smart: Pick<
    ReturnType<typeof useCreationDraft>,
    | 'source'
    | 'messages'
    | 'pending'
    | 'nativeSession'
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
  groupLayout?: boolean
  sendDraft: (selection: DraftGenerationSelection) => void
  placeholder?: string
  failureMessage: string
  feedback?: ReactNode
  targetHost: ExecutionHostId
  targetKey?: string
  workspaceTools?: boolean
}) {
  const t = useTranslate()
  const { stop } = smart
  const title = useId()
  const source = useRef<HTMLTextAreaElement>(null)
  const { agent, detected, ensureAgents } = useSmartDraftAgent()
  const model = agent ? smart.models[agent] : undefined
  const workspaceUnavailable =
    !window.api.onSmartDraftNativeSession || targetHost !== LOCAL_EXECUTION_HOST_ID
      ? t(
          'smartDraft.workspaceLocalOnly',
          'Workspace tools in Smart are available on this computer.'
        )
      : agent !== 'codex'
        ? t('smartDraft.workspaceCodexOnly', 'Choose Codex to use workspace approvals.')
        : undefined
  const choices = useSmartDraftSelection({ agent, model, targetHost, targetKey, stop })
  const workspaceChosen = choices.kind === 'workspace'
  const workspace = workspaceChosen ? choices.workspace : undefined

  useEffect(() => {
    void ensureAgents().catch(() => undefined)
    source.current?.focus()
  }, [ensureAgents])

  const canSend = Boolean(
    choices.selection &&
    smart.source.trim() &&
    (!workspaceChosen || (workspaceTools && !workspaceUnavailable))
  )
  const send = () => {
    if (choices.selection && !smart.pending && canSend) {
      source.current?.focus()
      sendDraft(choices.selection)
    }
  }
  const failures = {
    'workspace-unavailable': t(
      'smartDraft.workspaceUnavailable',
      'This workspace can’t start Smart with approvals. Choose another workspace or Draft only.'
    ),
    unavailable: t(
      'projectGroupDraft.agentUnavailable',
      'The selected agent is unavailable. Check its setup or choose another agent.'
    ),
    'model-unavailable': t(
      'smartDraft.modelUnavailable',
      'This model is unavailable. Choose another model.'
    ),
    'effort-unavailable': t(
      'smartDraft.effortUnavailable',
      'This effort is unavailable for the selected model. Choose another effort or Default.'
    ),
    'group-unavailable': t(
      'smartDraft.groupUnavailable',
      'This project group is unavailable to Smart.'
    ),
    'group-empty': t(
      'smartDraft.groupEmpty',
      'This project group has no directories to use as context.'
    ),
    'group-host-unsupported': t(
      'smartDraft.groupHostUnsupported',
      'Smart can only use project groups on this computer.'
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
          : groupLayout
            ? 'border-t border-border pt-4 min-[68rem]:border-s min-[68rem]:border-t-0 min-[68rem]:ps-4 min-[68rem]:pt-0'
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
      {agent ? (
        <DraftContextPicker
          selection={choices}
          disabled={smart.pending}
          workspaceTools={workspaceTools}
          workspaceUnavailable={workspaceUnavailable}
        />
      ) : null}
      <DraftConversation
        messages={smart.messages}
        source={smart.source}
        pending={smart.pending}
        sourceRef={source}
        placeholder={placeholder}
        onSourceChange={smart.changeSource}
        onSend={send}
      />
      {workspaceTools && smart.pending && smart.nativeSession ? (
        <DraftWorkspaceApproval
          key={smart.nativeSession.sessionId}
          sessionId={smart.nativeSession.sessionId}
          onStop={smart.stop}
        />
      ) : null}
      <DraftConversationToolbar
        agent={agent}
        model={model}
        onModelChange={(provider, next) => {
          if (next !== model) {
            choices.clearEffort()
          }
          smart.setModel(provider, next)
        }}
        effort={choices.effort}
        onEffortChange={choices.setEffort}
        pending={smart.pending}
        canSend={canSend}
        modelDisabled={workspaceChosen && (!workspace || Boolean(workspaceUnavailable))}
        workspace={workspace}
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
