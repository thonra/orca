import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUp, Square, X } from 'lucide-react'
import { DraftConversation } from '@/components/creation/DraftConversation'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { readNativeDetectedAgents } from '@/store/slices/agent-inventory/local-detected-agent-store-state'
import { DRAFT_AGENTS, type DraftAgent } from '../../../../shared/text-generation/draft-generation'
import { getCommitMessageAgentSpec } from '../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type {
  BotSmartDraftRequest,
  BotSmartProposal
} from '../../../../shared/bots/bot-smart-draft'
import type { useNewBotSmart } from './use-new-bot-smart'
import { BotAgentLaunchPicker } from './BotAgentLaunchPicker'
import type { BotAgentMenu } from './use-bot-agent-choices'
import type { useBotAgentSetup } from './use-bot-agent-setup'

const DEFAULT_MODEL = 'orca-draft-default'

export function NewBotSmartPanel({
  smart,
  currentDraft,
  onApply,
  onHide,
  onDiscard,
  agentSetup,
  menu
}: {
  smart: ReturnType<typeof useNewBotSmart>
  currentDraft: BotSmartDraftRequest['currentDraft']
  onApply: (draft: BotSmartProposal) => void
  onHide: () => void
  onDiscard: () => void
  agentSetup: ReturnType<typeof useBotAgentSetup>
  menu: BotAgentMenu
}) {
  const t = useTranslate()
  const title = useId()
  const providerLabel = useId()
  const modelLabel = useId()
  const source = useRef<HTMLTextAreaElement>(null)
  const detected = useAppStore(readNativeDetectedAgents)
  const ensureAgents = useAppStore((state) => state.ensureNativeDetectedAgents)
  const disabledAgents = useAppStore((state) => state.settings?.disabledTuiAgents)
  const defaultAgent = useAppStore((state) => state.settings?.defaultTuiAgent)
  const [selected, setSelected] = useState<DraftAgent | undefined>()
  const [models, setModels] = useState<Partial<Record<DraftAgent, string>>>({})
  const agents = DRAFT_AGENTS.filter(
    (agent) => detected?.includes(agent) && !disabledAgents?.includes(agent)
  )
  const agent = agents.find((choice) => choice === (selected ?? defaultAgent)) ?? agents[0]
  const model = agent ? models[agent] : undefined
  const spec = agent ? getCommitMessageAgentSpec(agent) : undefined

  useEffect(() => {
    void ensureAgents().catch(() => undefined)
    source.current?.focus()
  }, [ensureAgents])

  const send = () => {
    if (agent) {
      void smart.generate(agent, model, currentDraft, onApply)
    }
  }
  const failures = {
    unavailable: t(
      'projectGroupDraft.agentUnavailable',
      'The selected agent is unavailable. Check its setup or choose another agent.'
    ),
    'timed-out': t(
      'projectGroupDraft.timedOut',
      'The agent ran out of time. Try generating the draft again.'
    ),
    canceled: t('projectGroupDraft.canceled', 'Generation was canceled.'),
    failed: t(
      'bots.new.smart.failed',
      'Couldn’t draft a reply. Try again or edit the bot manually.'
    )
  }

  return (
    <aside
      aria-labelledby={title}
      className="min-w-0 space-y-3 border-t border-border pt-3 sm:min-h-0 sm:overflow-y-auto sm:border-s sm:border-t-0 sm:ps-4 sm:pt-0 scrollbar-sleek"
    >
      <header className="flex items-center justify-between">
        <h2 id={title} className="text-sm font-medium">
          {t('projectGroupDraft.open', 'Smart')}
        </h2>
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          onClick={onHide}
          aria-label={t('projectGroupDraft.close', 'Close')}
        >
          <X aria-hidden />
        </Button>
      </header>
      <DraftConversation
        messages={smart.messages}
        source={smart.source}
        pending={smart.pending}
        sourceRef={source}
        placeholder={t('bots.new.smart.goal', 'What should this bot do?')}
        onSourceChange={smart.changeSource}
        onSend={send}
      />
      <div className="flex items-center justify-between gap-2">
        {smart.pending ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('projectGroupDraft.generating', 'Thinking…')}
          </p>
        ) : (
          <Button variant="ghost" type="button" size="sm" onClick={onDiscard}>
            {t('bots.new.smart.discard', 'Discard draft')}
          </Button>
        )}
        {smart.pending ? (
          <Button variant="outline" type="button" size="sm" onClick={smart.stop}>
            <Square aria-hidden />
            {t('bots.new.smart.stop', 'Stop')}
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={!agent || !smart.source.trim()} onClick={send}>
            <ArrowUp aria-hidden />
            {smart.failure
              ? t('projectGroupDraft.retry', 'Try again')
              : t('projectGroupDraft.send', 'Send')}
          </Button>
        )}
      </div>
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
      {agent ? (
        <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
          <div className="min-w-0 space-y-1">
            <Label htmlFor={providerLabel}>
              {t('projectGroupDraft.agent', 'Agent on this device')}
            </Label>
            <Select
              value={agent}
              disabled={smart.pending}
              onValueChange={(value) => setSelected(agents.find((entry) => entry === value))}
            >
              <SelectTrigger id={providerLabel} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {agents.map((entry) => (
                  <SelectItem key={entry} value={entry}>
                    {getCommitMessageAgentSpec(entry)?.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0 space-y-1">
            <Label htmlFor={modelLabel}>{t('bots.new.smart.draftModel', 'Model')}</Label>
            <Select
              value={model ?? DEFAULT_MODEL}
              disabled={smart.pending}
              onValueChange={(value) =>
                setModels((previous) => ({
                  ...previous,
                  [agent]: value === DEFAULT_MODEL ? undefined : value
                }))
              }
            >
              <SelectTrigger id={modelLabel} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={DEFAULT_MODEL}>
                  {t('bots.new.smart.defaultModel', 'Default')}
                </SelectItem>
                {spec?.models
                  .filter(({ id }) => id !== 'default')
                  .map(({ id, label }) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          {detected === null
            ? t('projectGroupDraft.checkingAgents', 'Checking for agents…')
            : t(
                'projectGroupDraft.noAgent',
                'Install or enable Codex or Claude Code to generate a draft.'
              )}
        </p>
      )}
      {menu.choices.length ? (
        <div className="space-y-1 border-t border-border pt-3">
          <Label>{t('bots.new.smart.botAgent', 'Bot agent')}</Label>
          <BotAgentLaunchPicker
            model={menu.model}
            choices={menu.choices}
            value={agentSetup.setup}
            onChange={agentSetup.setSetup}
            keptPermission={agentSetup.intent}
            chatDefault={agentSetup.chatDefault}
            showChatDefaultHint={false}
          />
        </div>
      ) : null}
    </aside>
  )
}
