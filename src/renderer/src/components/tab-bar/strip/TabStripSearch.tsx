import { lazy, Suspense, useRef, useState } from 'react'
import {
  Check,
  FileText,
  Globe2,
  ListFilter,
  MessageCircle,
  MessagesSquare,
  Smartphone,
  SquareTerminal,
  SlidersHorizontal
} from 'lucide-react'
import { toDisplayUrl } from '@/components/browser-pane/describe-page/browser-page-url-display'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  currentTabNamingOwner,
  type TabNamingOwner
} from '@/lib/workspace/tabs/workspace-tab-naming-candidates'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { projectedStructuredChatTabSavedName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import type { ClientHostedBrowserRow } from '../../../../../shared/browser/client-hosting/client-hosted-browser-rows'
import { getClientHostedBrowserRowLabel } from '../browser-tabs/client-hosted-browser-row-label'
import { tabItemLabel } from '../model/tab-bar-item-label'
import type { TabBarItem } from '../model/tab-bar-item-model'
import type { TabBarItemActions } from '../model/use-tab-bar-item-actions'

const WorkspaceTabOrganizer = lazy(() =>
  import('./WorkspaceTabOrganizer').then(({ WorkspaceTabOrganizer }) => ({
    default: WorkspaceTabOrganizer
  }))
)

type TabStripSearchProps = {
  worktreeId: string
  items: readonly TabBarItem[]
  clientHostedRows: readonly ClientHostedBrowserRow[]
  activeId: string | null
  generatedTitlesEnabled: boolean
  actions: TabBarItemActions
  activateClientHostedRow: (pageId: string) => void
  className: string
}

export function TabStripSearch(props: TabStripSearchProps): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [organizer, setOrganizer] = useState<TabNamingOwner | null>(null)
  const openingOrganizer = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const returnPending = useRef(false)
  const terminalSelected = useRef(false)
  const organizeLabel = t('workspace.tabOrganizer.title', 'Organize tabs')
  const returnToSearch = () => {
    returnPending.current = true
    setOrganizer(null)
  }
  const label = t('tabStripSearch.title', 'Search tabs')
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            terminalSelected.current = false
            setQuery('')
          }
          setOpen(nextOpen)
        }}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className={props.className}
                data-tab-strip-search=""
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                aria-label={label}
              >
                <ListFilter className="size-3.5" aria-hidden />
              </Button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {label}
          </TooltipContent>
        </Tooltip>
        <PopoverContent
          aria-label={label}
          align="end"
          side="bottom"
          sideOffset={6}
          tone="menu"
          className="w-72 max-w-(--radix-popover-content-available-width)"
          onOpenAutoFocus={(event) => {
            openingOrganizer.current = false
            event.preventDefault()
            input.current?.focus({ preventScroll: true })
          }}
          onCloseAutoFocus={(event) => {
            // The terminal activator already focuses xterm or its chat composer.
            if (terminalSelected.current || openingOrganizer.current) {
              event.preventDefault()
            }
          }}
        >
          <TabStripSearchList
            {...props}
            input={input}
            query={query}
            onQueryChange={setQuery}
            trailing={
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="mr-1 shrink-0"
                    aria-label={organizeLabel}
                    onKeyDown={(event) => {
                      // cmdk handles Enter for its selected row. Let the button handle its own Enter.
                      if (event.key === 'Enter') {
                        event.stopPropagation()
                      }
                    }}
                    onClick={() => {
                      const owner = currentTabNamingOwner(useAppStore.getState())
                      if (owner?.worktreeId === props.worktreeId) {
                        openingOrganizer.current = true
                        setOrganizer(owner)
                        setOpen(false)
                      }
                    }}
                  >
                    <SlidersHorizontal className="size-3.5" aria-hidden />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{organizeLabel}</TooltipContent>
              </Tooltip>
            }
            onSelectTab={(type, activate) => {
              terminalSelected.current = type === 'terminal'
              setOpen(false)
              activate()
            }}
          />
        </PopoverContent>
      </Popover>
      {organizer ? (
        <Suspense fallback={null}>
          <WorkspaceTabOrganizer
            owner={organizer}
            onClose={returnToSearch}
            returnFocus={() => {
              if (returnPending.current) {
                returnPending.current = false
                setOpen(true)
              }
            }}
          />
        </Suspense>
      ) : null}
    </>
  )
}

function TabStripSearchList({
  items,
  clientHostedRows,
  activeId,
  generatedTitlesEnabled,
  actions,
  activateClientHostedRow,
  input,
  query,
  onQueryChange,
  trailing,
  onSelectTab
}: TabStripSearchProps & {
  input: React.RefObject<HTMLInputElement | null>
  query: string
  onQueryChange: (query: string) => void
  trailing: React.ReactNode
  onSelectTab: (type: TabBarItem['type'], activate: () => void) => void
}): React.JSX.Element {
  const t = useTranslate()
  const chatNames = useStructuredChatTabNames()
  const groups = {
    terminal: { heading: t('tabStripSearch.terminals', 'Terminals'), Icon: SquareTerminal },
    editor: { heading: t('tabStripSearch.editors', 'Editors'), Icon: FileText },
    browser: { heading: t('tabStripSearch.browsers', 'Browser'), Icon: Globe2 },
    'agent-session': { heading: t('tabStripSearch.chats', 'Chats'), Icon: MessageCircle },
    room: { heading: t('tabStripSearch.rooms', 'Rooms'), Icon: MessagesSquare },
    simulator: { heading: t('tabStripSearch.simulators', 'Simulators'), Icon: Smartphone }
  } satisfies Record<TabBarItem['type'], { heading: string; Icon: typeof FileText }>
  const activate = {
    terminal: actions.activateTerminal,
    editor: actions.activateFile,
    browser: actions.activateBrowserTab,
    'agent-session': actions.activateAgentSession,
    room: actions.activateAgentSession,
    simulator: actions.activateFile
  }
  type Entry = { id: string; label: string; detail: string; select: () => void }
  const entriesByType = Map.groupBy(
    items.map((item) => ({
      type: item.type,
      id: item.id,
      label: tabItemLabel(
        item,
        generatedTitlesEnabled,
        item.type === 'agent-session'
          ? projectedStructuredChatTabSavedName(item.data, chatNames)
          : null,
        t
      ),
      detail:
        item.type === 'editor'
          ? item.data.relativePath
          : item.type === 'browser'
            ? toDisplayUrl(item.data.url)
            : '',
      select: () => activate[item.type](item.id)
    })),
    (entry) => entry.type
  )
  const hostedEntries = clientHostedRows.map((row) => ({
    id: row.browserPageId,
    label: getClientHostedBrowserRowLabel(row, t),
    detail: toDisplayUrl(row.url),
    select: () => activateClientHostedRow(row.browserPageId)
  }))
  const activeType =
    items.find((item) => item.id === activeId)?.type ??
    (clientHostedRows.some((row) => row.browserPageId === activeId) ? 'browser' : null)
  const groupOrder: TabBarItem['type'][] = [
    'terminal',
    'editor',
    'browser',
    'agent-session',
    'room',
    'simulator'
  ]
  if (activeType) {
    groupOrder.splice(groupOrder.indexOf(activeType), 1)
    groupOrder.unshift(activeType)
  }

  function renderGroup(type: TabBarItem['type'], entries: Entry[]): React.JSX.Element | null {
    if (entries.length === 0) {
      return null
    }
    const { heading, Icon } = groups[type]
    const active = entries.find((entry) => entry.id === activeId)
    const ordered = active ? [active, ...entries.filter((entry) => entry !== active)] : entries
    return (
      <CommandGroup key={type} value={type} heading={heading} variant="menu">
        {ordered.map(({ id, label, detail, select }) => {
          const current = id === activeId
          return (
            <CommandItem
              key={id}
              value={id}
              keywords={[label, detail, heading]}
              density="menu"
              selection="palette"
              emphasis={current ? 'current' : undefined}
              aria-current={current ? 'true' : undefined}
              data-current={current ? 'true' : undefined}
              title={detail && detail !== label ? detail : label}
              onSelect={() => onSelectTab(type, select)}
            >
              <Icon className="size-3.5 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {current ? <Check className="size-3.5" aria-hidden /> : null}
            </CommandItem>
          )
        })}
      </CommandGroup>
    )
  }

  const label = t('tabStripSearch.title', 'Search tabs')
  return (
    <Command
      surface="menu"
      density="menu"
      label={label}
      filter={(_value, query, keywords) => {
        const fields = keywords?.map((field) => field.toLocaleLowerCase()) ?? []
        return query
          .trim()
          .toLocaleLowerCase()
          .split(/\s+/)
          .every((word) => fields.some((field) => field.includes(word)))
          ? 1
          : 0
      }}
    >
      <CommandInput
        ref={input}
        value={query}
        onValueChange={onQueryChange}
        trailing={trailing}
        placeholder={t('tabStripSearch.placeholder', 'Filter by title or type…')}
      />
      <CommandList className="max-h-[min(18rem,var(--radix-popover-content-available-height)-3rem)]">
        <CommandEmpty>{t('tabStripSearch.empty', 'No matching tabs')}</CommandEmpty>
        {groupOrder.map((type) => {
          const entries = entriesByType.get(type) ?? []
          return renderGroup(type, type === 'browser' ? [...entries, ...hostedEntries] : entries)
        })}
      </CommandList>
    </Command>
  )
}
