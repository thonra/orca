import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { NativeChatModelCombobox } from '@/components/native-chat/session/options/controls/NativeChatModelCombobox'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { discoverRuntimeCommitMessageModels } from '@/runtime/source-control/git/runtime-git-generation-client'
import type { SessionOptionSelectChoice } from '../../../../shared/native-chat/input/native-chat-session-options'
import {
  getCommitMessageAgentSpec,
  type CommitMessageModel
} from '../../../../shared/source-control/ai/generation/commit-message-agent-spec'
import {
  draftWorkspaceSelector,
  type DraftAgent,
  type DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-wire'

const DEFAULT = 'orca-draft-default'

export function DraftModelPicker({
  agent,
  model,
  onModelChange,
  disabled,
  workspace
}: {
  agent: DraftAgent
  model: string | undefined
  onModelChange: (agent: DraftAgent, model?: string) => void
  disabled: boolean
  workspace?: DraftWorkspace
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [catalog, setCatalog] = useState<
    Record<string, readonly Pick<CommitMessageModel, 'id' | 'label' | 'description'>[]>
  >({})
  const worktree = workspace ? draftWorkspaceSelector(workspace) : undefined
  const catalogKey = worktree ? `${agent}:${worktree}` : agent
  const spec = getCommitMessageAgentSpec(agent)
  const provider = spec?.label ?? agent
  const choices: SessionOptionSelectChoice[] = [
    { value: DEFAULT, label: t('bots.new.smart.defaultModel', 'Default') },
    ...(catalog[catalogKey] ?? (worktree ? [] : (spec?.models ?? [])))
      .filter(({ id }) => id !== 'default')
      .map(({ id, label, description }) => ({ value: id, label, description }))
  ]
  if (model && !choices.some((choice) => choice.value === model)) {
    choices.push({ value: model, label: model })
  }
  const value = model ?? DEFAULT
  const label = choices.find((choice) => choice.value === value)?.label
  const pickerLabel = t('smartDraft.model', 'Model')
  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (next && worktree) {
      void callStructuredAgentSession<AgentSessionModelCatalogResult>(
        { kind: 'local' },
        'agentSession.modelCatalog',
        { agent, worktree, waitForListing: true }
      )
        .then((result) => {
          if (result.origin !== 'unknown') {
            setCatalog((previous) => ({ ...previous, [catalogKey]: result.models }))
          }
        })
        .catch(() => undefined)
    } else if (next) {
      void discoverRuntimeCommitMessageModels(
        { target: { kind: 'local' }, worktreeId: null, worktreePath: '' },
        agent
      )
        .then((result) => {
          if (result.success && result.models.length > 0) {
            setCatalog((previous) => ({ ...previous, [catalogKey]: result.models }))
          }
        })
        .catch(() => undefined)
    }
  }
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <Tooltip>
        <PopoverTrigger asChild>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost-muted"
              size="xs-compact"
              className="min-w-0 shrink justify-start"
              aria-label={t('smartDraft.modelForAgent', 'Model for {{agent}}: {{model}}', {
                agent: provider,
                model: label ?? value
              })}
              disabled={disabled}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  changeOpen(true)
                }
              }}
            >
              <span className="truncate">
                {provider} · {label}
              </span>
              <ChevronDown className="size-3 shrink-0" aria-hidden />
            </Button>
          </TooltipTrigger>
        </PopoverTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {pickerLabel} · {provider} · {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        align="start"
        collisionPadding={8}
        tone="menu"
        aria-label={pickerLabel}
        className="flex w-80 max-w-(--radix-popover-content-available-width) flex-col"
      >
        <NativeChatModelCombobox
          choices={choices}
          currentValue={value}
          readOnly={disabled}
          readOnlyReason={null}
          busy={false}
          onSelect={(choice) => onModelChange(agent, choice === DEFAULT ? undefined : choice)}
        />
      </PopoverContent>
    </Popover>
  )
}
