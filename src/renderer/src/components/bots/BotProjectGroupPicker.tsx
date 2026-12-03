import { useState, type Ref } from 'react'
import { Check, ChevronDown, FolderTree, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  botProjectGroupKey,
  type BotProjectGroupFilter
} from '../../../../shared/bots/bot-project-groups'
import { useBotProjectGroupOptions } from './use-bot-project-group-options'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { ProjectGroup } from '../../../../shared/project/groups/project-group-types'

type GroupOption = {
  key: string
  label: string
  detail?: string
  value: BotProjectGroupFilter
  group?: ProjectGroup
}

export function BotProjectGroupPicker({
  value,
  fieldLabel,
  ungroupedLabel,
  onChange,
  sidebar = false,
  required = false,
  disabled,
  triggerRef,
  onCreate,
  hostId,
  showSelectedDetail = false
}: {
  value: BotProjectGroupFilter | 'unavailable'
  fieldLabel?: string
  ungroupedLabel?: string
  onChange: (value: BotProjectGroupFilter, group?: ProjectGroup) => void
  sidebar?: boolean
  required?: boolean
  disabled?: boolean
  triggerRef?: Ref<HTMLButtonElement>
  onCreate?: () => void
  hostId?: ExecutionHostId | null
  showSelectedDetail?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { options: allOptions, fallbackHostLabel } = useBotProjectGroupOptions(
    typeof value === 'object' ? value.hostId : undefined
  )
  const options =
    hostId === undefined
      ? allOptions
      : [...Map.groupBy(allOptions, (option) => option.key).values()].flatMap(
          ([option, duplicate]) =>
            !duplicate && option.value.hostId === hostId && !option.group.connectionId
              ? [option]
              : []
        )

  const all: GroupOption = { key: 'all', label: t('bots.projectGroup.all', 'All'), value: 'all' }
  const ungrouped: GroupOption = {
    key: 'default',
    label: required
      ? t('bots.teams.chooseProject', 'Choose a project group')
      : (ungroupedLabel ?? t('bots.projectGroup.default', 'Default')),
    value: 'default'
  }
  const fixed = sidebar ? [all, ungrouped] : required ? [] : [ungrouped]
  const current =
    value === 'unavailable'
      ? {
          key: 'unavailable',
          label: t('bots.projectGroup.unavailable', 'Project group unavailable'),
          detail: undefined
        }
      : typeof value === 'string'
        ? value === 'all'
          ? all
          : ungrouped
        : (options.find(({ key }) => key === botProjectGroupKey(value)) ?? {
            key: botProjectGroupKey(value),
            label: t('bots.projectGroup.unavailable', 'Project group unavailable'),
            detail: fallbackHostLabel,
            value
          })
  const label =
    fieldLabel ??
    (sidebar
      ? t('bots.projectGroup.filter', 'Filter bots by project group')
      : t('bots.projectGroup.field', 'Project group'))
  const searchLabel = t('bots.projectGroup.search', 'Search project groups')
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlight, setHighlight] = useState(current.key)
  const matches = (option: GroupOption, search: string): boolean =>
    `${option.label} ${option.detail ?? ''}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  const shown = options.filter((option) => matches(option, query))
  const fixedMatch = query.trim() ? fixed.find((option) => matches(option, query)) : undefined
  const fixedOptions = fixedMatch
    ? [fixedMatch, ...fixed.filter((option) => option !== fixedMatch)]
    : fixed
  const changeOpen = (next: boolean): void => {
    if (next) {
      setQuery('')
      setHighlight(current.key)
    }
    setOpen(next)
  }
  const optionRow = (option: GroupOption): React.JSX.Element => (
    <CommandItem
      key={option.key}
      value={option.key}
      selection="palette"
      aria-current={option.key === current.key ? 'true' : undefined}
      onSelect={() => {
        onChange(option.value, option.group)
        setOpen(false)
      }}
    >
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block">{option.label}</span>
        {option.detail ? (
          <span className="block text-2xs text-muted-foreground">{option.detail}</span>
        ) : null}
      </span>
      {option.key === current.key ? <Check aria-hidden className="size-3.5" /> : null}
    </CommandItem>
  )
  const fixedRows = <CommandGroup>{fixedOptions.map(optionRow)}</CommandGroup>
  const matchesFirst = Boolean(query.trim() && shown.length && !fixedMatch)

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          size={sidebar ? 'xs' : 'toolbar'}
          variant={sidebar ? 'sidebar-filter' : 'outline'}
          disabled={disabled}
          aria-label={`${label}: ${current.label}${current.detail ? `, ${current.detail}` : ''}`}
          data-active={sidebar && value !== 'all' ? true : undefined}
          className={cn('min-w-0 max-w-full', !sidebar && 'w-full')}
        >
          <FolderTree aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left" title={current.label}>
            {current.label}
            {showSelectedDetail && current.detail ? (
              <span className="text-muted-foreground"> · {current.detail}</span>
            ) : null}
          </span>
          <ChevronDown aria-hidden className="size-3 shrink-0 opacity-65" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        tone="menu"
        wheelScroll
        aria-label={label}
        className="w-[min(18rem,calc(100vw-1rem))]"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <Command
          label={searchLabel}
          density="menu"
          surface="menu"
          shouldFilter={false}
          loop
          value={highlight}
          onValueChange={setHighlight}
        >
          <CommandInput
            value={query}
            placeholder={searchLabel}
            aria-label={searchLabel}
            onValueChange={setQuery}
          />
          <CommandList className="max-h-[min(17rem,var(--radix-popover-content-available-height)-2.5rem)]">
            {matchesFirst || fixed.length === 0 ? null : (
              <>
                {fixedRows}
                <CommandSeparator alwaysRender variant="menu" />
              </>
            )}
            {shown.length > 0 ? (
              <CommandGroup>{shown.map(optionRow)}</CommandGroup>
            ) : (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                {query.trim()
                  ? t('bots.projectGroup.noMatches', 'No matching project groups.')
                  : t('bots.projectGroup.noGroups', 'No project groups yet.')}
              </p>
            )}
            {matchesFirst && fixed.length > 0 ? (
              <>
                <CommandSeparator alwaysRender variant="menu" />
                {fixedRows}
              </>
            ) : null}
            {onCreate && !query.trim() ? (
              <>
                <CommandSeparator alwaysRender variant="menu" />
                <CommandGroup>
                  <CommandItem
                    value="create-project-group"
                    selection="palette"
                    onSelect={() => {
                      setOpen(false)
                      onCreate()
                    }}
                  >
                    <Plus aria-hidden className="size-3.5" />
                    {t('bots.projectGroup.create', 'New project group…')}
                  </CommandItem>
                </CommandGroup>
              </>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
