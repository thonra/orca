import { useMemo, useState, type Ref } from 'react'
import { Check, ChevronDown, FolderTree, Plus } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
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
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStore } from '@/store'
import {
  botProjectGroupKey,
  projectGroupRef,
  type BotProjectGroupFilter
} from '../../../../shared/bots/bot-project-groups'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

type GroupOption = { key: string; label: string; detail?: string; value: BotProjectGroupFilter }

export function BotProjectGroupPicker({
  value,
  fieldLabel,
  ungroupedLabel,
  onChange,
  sidebar = false,
  disabled,
  triggerRef,
  onCreate
}: {
  value: BotProjectGroupFilter | 'unavailable'
  fieldLabel?: string
  ungroupedLabel?: string
  onChange: (value: BotProjectGroupFilter) => void
  sidebar?: boolean
  disabled?: boolean
  triggerRef?: Ref<HTMLButtonElement>
  onCreate?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const groups = useAppStore((s) => s.projectGroups)
  const unavailableHost = typeof value === 'object' ? value.hostId : undefined
  const rows = useMemo(
    () =>
      groups
        .map((group) => ({ group, ref: projectGroupRef(group) }))
        .sort(
          (a, b) =>
            a.group.name.localeCompare(b.group.name) ||
            a.group.createdAt - b.group.createdAt ||
            a.group.id.localeCompare(b.group.id)
        ),
    [groups]
  )
  const hostIds = useMemo(
    () => [...new Set(rows.map(({ ref }) => ref.hostId).concat(unavailableHost ?? []))],
    [rows, unavailableHost]
  )
  const hostNames = useAppStore(
    useShallow((s) => hostIds.map((host) => selectExecutionHostDisplayLabel(s, host, { t })))
  )
  const options = useMemo(() => {
    const labels = new Map(hostIds.map((host, index) => [host, hostNames[index]]))
    const counts = new Map<string, number>()
    const perHostCounts = new Map<string, number>()
    const siblings = new Map(rows.map(({ ref, group }) => [botProjectGroupKey(ref), group.name]))
    for (const { group, ref } of rows) {
      counts.set(group.name, (counts.get(group.name) ?? 0) + 1)
      const key = botProjectGroupKey({ hostId: ref.hostId, id: group.name })
      perHostCounts.set(key, (perHostCounts.get(key) ?? 0) + 1)
    }
    const grouped = rows.map(({ group, ref }): GroupOption => {
      const key = botProjectGroupKey(ref)
      const duplicate = (counts.get(group.name) ?? 0) > 1
      const sameHost =
        (perHostCounts.get(botProjectGroupKey({ hostId: ref.hostId, id: group.name })) ?? 0) > 1
      const parent =
        group.parentGroupId &&
        siblings.get(botProjectGroupKey({ hostId: ref.hostId, id: group.parentGroupId }))
      const host =
        duplicate || ref.hostId !== LOCAL_EXECUTION_HOST_ID ? labels.get(ref.hostId) : undefined
      return {
        key,
        label: group.name,
        value: ref,
        detail:
          [host, sameHost && (group.parentPath ?? parent)].filter(Boolean).join(' · ') || undefined
      }
    })
    const duplicates = new Map<string, number>()
    for (const option of grouped) {
      const key = JSON.stringify([option.label, option.detail])
      duplicates.set(key, (duplicates.get(key) ?? 0) + 1)
    }
    const positions = new Map<string, number>()
    return grouped.map((option) => {
      const key = JSON.stringify([option.label, option.detail])
      if ((duplicates.get(key) ?? 0) < 2) {
        return option
      }
      const number = (positions.get(key) ?? 0) + 1
      positions.set(key, number)
      return {
        ...option,
        detail: t('bots.projectGroup.duplicate', '{{host}} · Group {{number}}', {
          host: option.detail,
          number
        })
      }
    })
  }, [rows, hostIds, hostNames, t])

  const all: GroupOption = { key: 'all', label: t('bots.projectGroup.all', 'All'), value: 'all' }
  const ungrouped: GroupOption = {
    key: 'default',
    label: ungroupedLabel ?? t('bots.projectGroup.default', 'Default'),
    value: 'default'
  }
  const fixed = sidebar ? [all, ungrouped] : [ungrouped]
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
            detail: hostNames[hostIds.indexOf(value.hostId)],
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
        onChange(option.value)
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
            {matchesFirst ? null : (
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
            {matchesFirst ? (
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
