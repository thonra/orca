import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  DraftAgent,
  DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'
import { DraftConversation } from './DraftConversation'
import { DraftConversationToolbar } from './DraftConversationToolbar'
import { useSmartDraftAgent } from './use-smart-draft-agent'
import { DraftWorkspacePicker } from './DraftWorkspacePicker'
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
  allowWorkspace = true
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
  sendDraft: (agent: DraftAgent, model?: string, workspace?: DraftWorkspace) => void
  placeholder?: string
  failureMessage: string
  feedback?: ReactNode
  targetHost: ExecutionHostId
  targetKey?: string
  allowWorkspace?: boolean
}) {
  const t = useTranslate()
  const { stop } = smart
  const title = useId()
  const source = useRef<HTMLTextAreaElement>(null)
  const { agent, detected, ensureAgents } = useSmartDraftAgent()
  const model = agent ? smart.models[agent] : undefined
  const [choice, setChoice] = useState<'draft-only' | 'ask'>('draft-only')
  const [workspace, setWorkspace] = useState<DraftWorkspace>()
  const scope = JSON.stringify([targetHost, targetKey, agent])
  const previousScope = useRef(scope)
  const workspaceUnavailable =
    !window.api.onSmartDraftNativeSession || targetHost !== LOCAL_EXECUTION_HOST_ID
      ? t(
          'smartDraft.workspaceLocalOnly',
          'Workspace tools in Smart are available on this computer.'
        )
      : agent !== 'codex'
        ? t('smartDraft.workspaceCodexOnly', 'Choose Codex to use workspace approvals.')
        : undefined
  const permission = !allowWorkspace || workspaceUnavailable ? 'draft-only' : choice

  useLayoutEffect(() => {
    if (previousScope.current !== scope) {
      previousScope.current = scope
      if (choice === 'ask') {
        stop()
      }
      setWorkspace(undefined)
      setChoice('draft-only')
    }
  }, [scope, choice, stop])

  useEffect(() => {
    void ensureAgents().catch(() => undefined)
    source.current?.focus()
  }, [ensureAgents])

  const canSend = Boolean(
    agent && smart.source.trim() && (permission === 'draft-only' || workspace)
  )
  const send = () => {
    if (agent && !smart.pending && canSend) {
      source.current?.focus()
      sendDraft(
        agent,
        model,
        permission === 'ask' && workspace
          ? { kind: workspace.kind, instanceId: workspace.instanceId, permission }
          : undefined
      )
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
      {permission === 'ask' ? (
        <DraftWorkspacePicker chosen={workspace} disabled={smart.pending} onChoose={setWorkspace} />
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
      {smart.pending && smart.nativeSession ? (
        <DraftWorkspaceApproval
          key={smart.nativeSession.sessionId}
          sessionId={smart.nativeSession.sessionId}
          onStop={smart.stop}
        />
      ) : null}
      <DraftConversationToolbar
        agent={agent}
        model={model}
        onModelChange={smart.setModel}
        pending={smart.pending}
        canSend={canSend}
        permission={smart.pending ? (smart.nativeSession?.permission ?? permission) : permission}
        workspaceUnavailable={workspaceUnavailable}
        workspace={workspace}
        onPermissionChange={setChoice}
        allowWorkspace={allowWorkspace}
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
