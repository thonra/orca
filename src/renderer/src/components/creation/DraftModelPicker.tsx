import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Loader2 } from 'lucide-react'
import { NativeChatModelCombobox } from '@/components/native-chat/session/options/controls/NativeChatModelCombobox'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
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
  type DraftModelListing,
  type DraftWorkspace
} from '../../../../shared/text-generation/draft-generation'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-wire'
import { structuredModelEfforts } from '../../../../shared/agent-session/options/model-catalog/structured-agent-session-discovered-model'
import { orderEffortLevels } from '../../../../shared/agent-session/options/view/effort-level-order'
import { joinHostModelListingWait } from '../../../../shared/agent-session/options/model-catalog/host-model-listing-waits'

const DEFAULT = 'orca-draft-default'
type CatalogState = 'loading' | 'ready' | 'empty' | 'unavailable' | 'failed'
type CatalogModels = readonly CommitMessageModel[]
type Catalog = {
  key: string
  request: number
  status: CatalogState
  models?: CatalogModels
}

export function DraftModelPicker({
  agent,
  model,
  effort,
  onModelChange,
  onEffortChange,
  disabled,
  workspace
}: {
  agent: DraftAgent
  model: string | undefined
  effort?: string
  onModelChange: (agent: DraftAgent, model?: string) => void
  onEffortChange: (effort?: string) => void
  disabled: boolean
  workspace?: DraftWorkspace
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const [catalog, setCatalog] = useState<Catalog>()
  const [request, setRequest] = useState(0)
  const worktree = workspace ? draftWorkspaceSelector(workspace) : undefined
  const catalogKey = worktree ? `${agent}:${worktree}` : agent
  const current = catalog?.key === catalogKey ? catalog : undefined
  const status = current?.request === request ? current.status : 'loading'
  const spec = getCommitMessageAgentSpec(agent)
  const provider = spec?.label ?? agent
  const choices: SessionOptionSelectChoice[] = [
    { value: DEFAULT, label: t('bots.new.smart.defaultModel', 'Default') },
    ...(current?.models ?? (worktree ? [] : (spec?.models ?? [])))
      .filter(({ id }) => id !== 'default')
      .map(({ id, label, description }) => ({ value: id, label, description }))
  ]
  if (model && !choices.some((choice) => choice.value === model)) {
    choices.push({ value: model, label: model })
  }
  const value = model ?? DEFAULT
  const label = choices.find((choice) => choice.value === value)?.label
  const pickerLabel = t('smartDraft.model', 'Model')
  const effortLabel = t('smartDraft.effort', 'Effort')
  const effortChoices = orderEffortLevels(
    current?.models
      ?.find(({ id }) => id === model)
      ?.thinkingLevels?.map(({ id, label }) => ({
        value: id,
        label
      })) ?? []
  )
  const selectedEffort = effortChoices.find((choice) => choice.value === effort)
  const defaultLabel = t('bots.new.smart.defaultModel', 'Default')
  useEffect(() => {
    if (!open) {
      return
    }
    const publish = (status: CatalogState, models?: CatalogModels) =>
      setCatalog((previous) => ({
        key: catalogKey,
        request,
        status,
        models: models ?? (previous?.key === catalogKey ? previous.models : undefined)
      }))
    if (worktree) {
      return joinHostModelListingWait(
        `smart:local:${catalogKey}`,
        () =>
          callStructuredAgentSession<AgentSessionModelCatalogResult>(
            { kind: 'local' },
            'agentSession.modelCatalog',
            { agent, worktree, waitForListing: true }
          ),
        (result) => {
          const models =
            result?.origin !== 'unknown'
              ? result?.models?.map((entry) => ({
                  id: entry.id,
                  label: entry.label,
                  description: entry.description,
                  thinkingLevels: structuredModelEfforts(entry).map(({ value, label }) => ({
                    id: value,
                    label
                  }))
                }))
              : undefined
          if (result?.listingInProgress) {
            publish('loading', models)
          } else if (!result || result.unavailable) {
            publish('failed')
          } else if (result.origin === 'unknown') {
            publish('unavailable')
          } else {
            publish(
              result.models.some(({ id }) => id && id !== 'default') ? 'ready' : 'empty',
              models
            )
          }
        }
      )
    }
    let active = true
    const listing: Promise<DraftModelListing | null> =
      window.api.listSmartDraftModels?.(agent) ??
      discoverRuntimeCommitMessageModels(
        { target: { kind: 'local' }, worktreeId: null, worktreePath: '' },
        agent
      ).then((result) => (result.success ? { models: result.models, confirmed: false } : null))
    void listing.then(
      (result) => {
        if (active) {
          publish(
            !result ? 'failed' : result.models.length ? 'ready' : 'empty',
            result?.models.map(({ thinkingLevels, ...entry }) => ({
              ...entry,
              ...(result.confirmed ? { thinkingLevels } : {})
            }))
          )
        }
      },
      () => {
        if (active) {
          publish('failed')
        }
      }
    )
    return () => {
      active = false
    }
  }, [agent, catalogKey, open, request, worktree])

  const reload = () => setRequest((revision) => revision + 1)
  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (next && !open) {
      reload()
    }
  }
  const statusMessage =
    status === 'loading'
      ? t('agentPicker.catalogLoading', 'Loading models…')
      : status === 'empty'
        ? t('agentPicker.catalogEmpty', '{{agent}} has no available models.', { agent: provider })
        : status === 'unavailable'
          ? t('agentPicker.catalogNotLoaded', '{{agent}} models have not loaded.', {
              agent: provider
            })
          : t('agentPicker.catalogLoadFailed', 'Could not load {{agent}} models.', {
              agent: provider
            })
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
          {effortChoices.length
            ? ` · ${effortLabel}: ${selectedEffort?.label ?? defaultLabel}`
            : ''}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        ref={content}
        side="top"
        align="start"
        collisionPadding={8}
        tone="menu"
        aria-label={pickerLabel}
        className="flex w-80 max-w-(--radix-popover-content-available-width) flex-col"
      >
        {status === 'ready' ? null : (
          <div className="flex min-w-0 items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span className="flex min-w-0 flex-1 items-center gap-1.5" role="status">
              {status === 'loading' ? (
                <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" aria-hidden />
              ) : null}
              {statusMessage}
            </span>
            {status === 'failed' || status === 'unavailable' ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  content.current?.querySelector<HTMLInputElement>('input')?.focus()
                  reload()
                }}
              >
                {t('projectGroupDraft.retry', 'Try again')}
              </Button>
            ) : null}
          </div>
        )}
        <NativeChatModelCombobox
          choices={choices}
          currentValue={value}
          readOnly={disabled}
          readOnlyReason={null}
          busy={status === 'loading' && choices.length === 1}
          onSelect={(choice) => onModelChange(agent, choice === DEFAULT ? undefined : choice)}
        />
        {effortChoices.length ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border px-3 py-2">
            <span className="text-xs text-muted-foreground">{effortLabel}</span>
            <ToggleGroup
              type="single"
              variant="segmented"
              size="xs"
              spacing={0.5}
              aria-label={effortLabel}
              value={selectedEffort?.value ?? DEFAULT}
              disabled={disabled}
              className="flex-wrap"
              onValueChange={(next) => {
                if (next) {
                  onEffortChange(next === DEFAULT ? undefined : next)
                }
              }}
            >
              <ToggleGroupItem value={DEFAULT}>{defaultLabel}</ToggleGroupItem>
              {effortChoices.map(({ value, label }) => (
                <ToggleGroupItem key={value} value={value}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
