import { forwardRef, useRef, useState, type ComponentPropsWithoutRef } from 'react'
import { Check, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { getCommitMessageAgentSpec } from '../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { DraftAgent } from '../../../../shared/text-generation/draft-generation'
import { useSmartDraftAgent } from './use-smart-draft-agent'

export const SmartDraftTrigger = forwardRef<
  HTMLButtonElement,
  Omit<ComponentPropsWithoutRef<typeof Button>, 'children'>
>(function SmartDraftTrigger({ onClick, onKeyDown, ...props }, ref) {
  const t = useTranslate()
  const invoker = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const { agent, agents, detected, ensureAgents } = useSmartDraftAgent()
  const label = t('smartDraft.agentPreference', 'Drafting agent')
  const isMac = navigator.userAgent.includes('Mac')
  const reveal = (button: HTMLButtonElement) => {
    invoker.current = button
    setOpen(true)
    setFailed(false)
    void ensureAgents().catch(() => undefined)
  }
  const select = (choice: DraftAgent) => {
    setBusy(true)
    setFailed(false)
    void useAppStore
      .getState()
      .updateSettingsOrThrow({ smartDraftAgent: choice })
      .then(
        () => setOpen(false),
        () => setFailed(true)
      )
      .finally(() => setBusy(false))
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <PopoverAnchor asChild>
          <TooltipTrigger asChild>
            <Button
              ref={ref}
              type="button"
              size="sm"
              variant="outline"
              {...props}
              aria-keyshortcuts="Alt+Enter"
              onClick={(event) => {
                if (event.altKey) {
                  event.preventDefault()
                  reveal(event.currentTarget)
                } else {
                  onClick?.(event)
                }
              }}
              onKeyDown={(event) => {
                if (event.altKey && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  reveal(event.currentTarget)
                } else {
                  onKeyDown?.(event)
                }
              }}
            >
              <Sparkles aria-hidden />
              {t('projectGroupDraft.open', 'Smart')}
            </Button>
          </TooltipTrigger>
        </PopoverAnchor>
        <TooltipContent side="top" sideOffset={4}>
          <div className="flex items-center gap-2">
            {isMac
              ? t('smartDraft.agentOptionClick', 'Option-click to choose a drafting agent')
              : t('smartDraft.agentAltClick', 'Alt-click to choose a drafting agent')}
            <ShortcutKeyCombo keys={isMac ? ['⌥', '↩'] : ['Alt', 'Enter']} size="compact" />
          </div>
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label={label}
        align="start"
        tone="menu"
        className="w-44"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          invoker.current?.focus()
        }}
      >
        <div className="p-1">
          {agents.length ? (
            agents.map((choice) => (
              <Button
                key={choice}
                type="button"
                size="xs"
                variant="ghost"
                className="w-full justify-between"
                aria-current={agent === choice || undefined}
                disabled={busy}
                onClick={() => select(choice)}
              >
                {getCommitMessageAgentSpec(choice)?.label}
                {agent === choice && <Check className="size-3.5" aria-hidden />}
              </Button>
            ))
          ) : (
            <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
              {detected === null
                ? t('projectGroupDraft.checkingAgents', 'Checking for agents…')
                : t('smartDraft.noAgents', 'No drafting agents available.')}
            </p>
          )}
          {failed && (
            <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
              {t('smartDraft.preferenceFailed', 'Couldn’t save the drafting agent.')}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
})
