import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  closeWorkspaceInactiveTab,
  previewWorkspaceInactiveTabs,
  type WorkspaceInactiveTab
} from '@/lib/workspace/tabs/close/workspace-inactive-tabs'
import {
  isCurrentTabNamingOwner,
  type TabNamingOwner
} from '@/lib/workspace/tabs/workspace-tab-naming-candidates'
import { useAppStore } from '@/store'

const MS_PER_HOUR = 60 * 60 * 1_000

type Result = { closed: number; skipped: number; canReopen: boolean }

export function CloseInactiveTabsDialog({
  owner,
  onClose,
  returnFocus
}: {
  owner: TabNamingOwner
  onClose: () => void
  returnFocus: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [hours, setHours] = useState('168')
  const [rows, setRows] = useState<WorkspaceInactiveTab[] | null>(null)
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<'preview' | 'close' | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState(false)
  const request = useRef<AbortController | null>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const editorLabel = t('tabStripSearch.editors', 'Editors')
  const labels = {
    editor: editorLabel,
    diff: editorLabel,
    'conflict-review': editorLabel,
    'check-details': editorLabel,
    'git-graph': editorLabel,
    terminal: t('browser.tabActions.terminal', 'Terminal'),
    browser: t('tabStripSearch.browsers', 'Browser'),
    'agent-session': t('browser.tabActions.agent', 'Agent'),
    room: t('tabStripSearch.rooms', 'Rooms'),
    simulator: t('tabStripSearch.simulators', 'Simulators')
  }
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const selected = rows?.filter((row) => row.proof && !unchecked.has(row.tab.id)) ?? []

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (rows || result) {
      primary.current?.focus()
    }
  }, [rows, result])

  async function preview(): Promise<void> {
    const controller = new AbortController()
    request.current = controller
    setBusy('preview')
    setError(false)
    try {
      const reviewed = await previewWorkspaceInactiveTabs(
        owner,
        Number(hours) * MS_PER_HOUR,
        controller.signal
      )
      if (!controller.signal.aborted) {
        if (isCurrentTabNamingOwner(owner)) {
          setRows(reviewed)
          setUnchecked(new Set())
        } else {
          setError(true)
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setError(true)
      }
    }
    if (!controller.signal.aborted) {
      setBusy(null)
    }
  }

  async function apply(): Promise<void> {
    const controller = new AbortController()
    request.current = controller
    setBusy('close')
    const before = useAppStore.getState().recentlyClosedTabKindsByWorktree[owner.worktreeId]
    let closed = 0
    for (const row of selected) {
      if (controller.signal.aborted) {
        return
      }
      if (await closeWorkspaceInactiveTab(owner, row, controller.signal).catch(() => false)) {
        closed++
      }
    }
    if (!controller.signal.aborted) {
      const after = useAppStore.getState().recentlyClosedTabKindsByWorktree[owner.worktreeId]
      setResult({ closed, skipped: selected.length - closed, canReopen: before !== after })
      setBusy(null)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent
        size="list"
        scrollable
        busy={busy === 'close'}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus()
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {t('workspace.tabOrganizer.closeInactive', 'Close inactive tabs')}
          </DialogTitle>
          <DialogDescription>{owner.workspaceName}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div role="status" className="space-y-1 text-sm">
            <p>
              {t('workspace.tabOrganizer.closed', 'Closed {{count}} tabs.', {
                count: result.closed
              })}
            </p>
            {result.skipped ? (
              <p className="text-muted-foreground">
                {t(
                  'workspace.tabOrganizer.skipped',
                  'Kept {{count}} tabs that changed or could not be checked.',
                  { count: result.skipped }
                )}
              </p>
            ) : null}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="inactive-tab-age">
                {t('workspace.tabOrganizer.unusedFor', 'Unused for at least')}
              </Label>
              <Select
                value={hours}
                onValueChange={(value) => {
                  setHours(value)
                  setRows(null)
                }}
                disabled={busy !== null}
              >
                <SelectTrigger id="inactive-tab-age" className="min-w-32" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">{t('workspace.tabOrganizer.oneHour', '1 hour')}</SelectItem>
                  <SelectItem value="24">{t('workspace.tabOrganizer.oneDay', '1 day')}</SelectItem>
                  <SelectItem value="168">
                    {t('workspace.tabOrganizer.sevenDays', '7 days')}
                  </SelectItem>
                  <SelectItem value="720">
                    {t('workspace.tabOrganizer.thirtyDays', '30 days')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {busy ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
                {busy === 'preview'
                  ? t('workspace.tabOrganizer.checking', 'Checking tabs…')
                  : t('workspace.tabOrganizer.closing', 'Closing selected tabs…')}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {t(
                  'workspace.tabOrganizer.changed',
                  'The workspace changed. Reopen Organize tabs to try again.'
                )}
              </p>
            ) : null}
            {rows && busy === null ? (
              <>
                {!selected.length ? (
                  <p className="text-sm text-muted-foreground">
                    {t('workspace.tabOrganizer.noSelected', 'No tabs selected to close.')}
                  </p>
                ) : null}
                <ul className="scrollbar-sleek max-h-64 divide-y divide-border overflow-auto rounded-md border border-border">
                  {rows.map(({ tab, label, lastUsed, proof }) => (
                    <li key={tab.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      {proof ? (
                        <Checkbox
                          checked={!unchecked.has(tab.id)}
                          aria-label={t('workspace.tabOrganizer.includeClose', 'Close {{name}}', {
                            name: label
                          })}
                          onCheckedChange={(checked) =>
                            setUnchecked((previous) => {
                              const next = new Set(previous)
                              if (checked) {
                                next.delete(tab.id)
                              } else {
                                next.add(tab.id)
                              }
                              return next
                            })
                          }
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <p className="truncate" title={label}>
                          {label}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {labels[tab.contentType]}
                          {' · '}
                          {lastUsed === null
                            ? t('workspace.tabOrganizer.unknown', 'Unknown')
                            : date.format(lastUsed)}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {proof
                          ? t('workspace.tabOrganizer.close', 'Close')
                          : t('workspace.tabOrganizer.keep', 'Keep')}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        )}
        <DialogFooter>
          <Button size="sm" variant="ghost" disabled={busy === 'close'} onClick={onClose}>
            {result
              ? t('workspace.tabOrganizer.done', 'Done')
              : t('browser.tabActions.cancel', 'Cancel')}
          </Button>
          {result ? (
            result.canReopen ? (
              <Button
                ref={primary}
                size="sm"
                variant="outline"
                onClick={() => {
                  if (isCurrentTabNamingOwner(owner)) {
                    useAppStore.getState().reopenClosedTab(owner.worktreeId)
                  }
                }}
              >
                {t('keybindings.title.tabReopenClosed', 'Reopen closed tab')}
              </Button>
            ) : null
          ) : (
            <Button
              ref={primary}
              size="sm"
              variant={rows ? 'destructive' : 'default'}
              disabled={busy !== null || (rows !== null && selected.length === 0)}
              onClick={() => void (rows ? apply() : preview())}
            >
              {rows
                ? t('workspace.tabOrganizer.closeSelected', 'Close selected tabs')
                : t('workspace.tabOrganizer.preview', 'Preview inactive tabs')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
