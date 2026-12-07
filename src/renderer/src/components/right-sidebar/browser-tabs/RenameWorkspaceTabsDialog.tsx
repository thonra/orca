import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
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
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabTreeActionScope } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import {
  applyWorkspaceTabName,
  generateWorkspaceTabNames,
  type WorkspaceTabNamingSuggestion
} from '@/lib/workspace/tabs/workspace-tab-naming'
import type {
  TabNamingKind,
  TabNamingOwner
} from '@/lib/workspace/tabs/workspace-tab-naming-candidates'
import { WorkspaceRoomNameField, WorkspaceTabNameField } from './WorkspaceTabNameFields'
import { BrowserTabTreeActionScopeSelect } from './BrowserTabTreeActionScopeSelect'

type EditableRoomLabel = {
  id: string
  title: string
  apply: (name: string, signal: AbortSignal) => Promise<boolean>
}

const NO_EDITABLE_ROOMS: readonly EditableRoomLabel[] = []

type RenameStage =
  | { kind: 'select' }
  | { kind: 'generate'; done: number; total: number }
  | { kind: 'review'; suggestions: WorkspaceTabNamingSuggestion[] }
  | { kind: 'apply' }
  | { kind: 'failed' }

export function RenameWorkspaceTabsDialog({
  owner,
  counts,
  treePageCount,
  showTreeScope,
  onClose,
  returnFocus,
  editableSuggestions = false,
  roomLabels = NO_EDITABLE_ROOMS
}: {
  owner: TabNamingOwner
  counts: Record<TabNamingKind, number>
  treePageCount: number
  showTreeScope: boolean
  onClose: () => void
  returnFocus: () => void
  editableSuggestions?: boolean
  roomLabels?: readonly EditableRoomLabel[]
}): React.JSX.Element {
  const t = useTranslate()
  const [kinds, setKinds] = useState<ReadonlySet<TabNamingKind>>(
    () =>
      new Set(counts.web ? ['web'] : counts.agent ? ['agent'] : counts.terminal ? ['terminal'] : [])
  )
  const [scope, setScope] = useState<BrowserTabTreeActionScope>('workspace')
  const [includeRooms, setIncludeRooms] = useState(false)
  const [names, setNames] = useState<Record<string, string>>({})
  const [roomEdits, setRoomEdits] = useState<Record<string, string>>({})
  const [stage, setStage] = useState<RenameStage>({ kind: 'select' })
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const request = useRef<AbortController | null>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const reviewing = stage.kind === 'review'
  const working = stage.kind === 'generate' || stage.kind === 'apply'
  const actualScope = showTreeScope && kinds.has('web') ? scope : 'workspace'
  const visibleCounts = { ...counts, web: actualScope === 'tree' ? treePageCount : counts.web }
  const selectedCount =
    [...kinds].reduce((sum, kind) => sum + visibleCounts[kind], 0) +
    (includeRooms ? roomLabels.length : 0)
  const selected = reviewing
    ? stage.suggestions.flatMap((row) => {
        const name = (names[row.candidate.key] ?? row.name)?.trim()
        return row.name && name && name !== row.candidate.title && !excluded.has(row.candidate.key)
          ? [{ ...row, name }]
          : []
      })
    : []
  const selectedRooms =
    reviewing && includeRooms
      ? roomLabels.flatMap((room) => {
          const name = roomEdits[room.id]?.trim()
          return name && name !== room.title ? [{ room, name }] : []
        })
      : []
  const selectedNames = selected.length + selectedRooms.length
  const labels = {
    agent: t('browser.tabActions.agent', 'Agent'),
    terminal: t('browser.tabActions.terminal', 'Terminal'),
    web: t('browser.tabActions.web', 'Web')
  }
  const reasons = {
    changed: t('browser.tabActions.changed', 'Tab changed or closed'),
    'no-context': t('browser.tabActions.noContext', 'Too little context'),
    'no-suggestion': t('browser.tabActions.noSuggestion', 'No clear name'),
    'same-name': t('browser.tabActions.sameName', 'Already has this name'),
    'model-failed': t('browser.tabActions.modelFailed', 'Naming model unavailable or failed')
  }
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (reviewing) {
      primary.current?.focus()
    }
  }, [reviewing])

  function start(): void {
    const controller = new AbortController()
    request.current = controller
    const modelCount = selectedCount - (includeRooms ? roomLabels.length : 0)
    if (modelCount === 0) {
      setStage({ kind: 'review', suggestions: [] })
      return
    }
    setStage({ kind: 'generate', done: 0, total: modelCount })
    void generateWorkspaceTabNames(owner, kinds, actualScope, controller.signal, (done, total) => {
      if (!controller.signal.aborted) {
        setStage({ kind: 'generate', done, total })
      }
    })
      .then((suggestions) => {
        if (!controller.signal.aborted) {
          setExcluded(new Set())
          setStage({ kind: 'review', suggestions })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStage({ kind: 'failed' })
        }
      })
  }

  async function apply(): Promise<void> {
    const controller = new AbortController()
    request.current = controller
    setStage({ kind: 'apply' })
    let submitted = 0
    for (const suggestion of selected) {
      if (
        await applyWorkspaceTabName(owner, actualScope, suggestion, controller.signal).catch(
          () => false
        )
      ) {
        submitted++
      }
    }
    for (const { room, name } of selectedRooms) {
      if (await room.apply(name, controller.signal).catch(() => false)) {
        submitted++
      }
    }
    if (controller.signal.aborted) {
      return
    }
    const skipped = selectedNames - submitted
    if (submitted > 0) {
      toast.success(
        t('browser.tabActions.renameSubmitted', 'Submitted names for {{count}} tabs', {
          count: submitted
        })
      )
    }
    if (skipped > 0) {
      toast.info(
        t('browser.tabActions.skippedChanged', 'Skipped {{count}} tabs that changed or closed', {
          count: skipped
        })
      )
    }
    onClose()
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
        busy={stage.kind === 'apply'}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus()
        }}
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (reviewing && selectedNames) {
              void apply()
            } else if (!reviewing && !working && selectedCount) {
              start()
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('browser.tabActions.rename', 'Rename tabs')}</DialogTitle>
            <DialogDescription>{owner.workspaceName}</DialogDescription>
          </DialogHeader>
          {!reviewing && !working ? (
            <div className="space-y-3">
              <fieldset className="flex flex-wrap gap-x-5 gap-y-3">
                <legend className="mb-2 text-sm font-medium">
                  {t('browser.tabActions.tabTypes', 'Tab types')}
                </legend>
                {(['agent', 'terminal', 'web'] as const).map((kind) => (
                  <label className="flex items-center gap-2 text-sm" key={kind}>
                    <Checkbox
                      checked={kinds.has(kind)}
                      onCheckedChange={(checked) =>
                        setKinds((old) => {
                          const next = new Set(old)
                          if (checked === true) {
                            next.add(kind)
                          } else {
                            next.delete(kind)
                          }
                          return next
                        })
                      }
                    />
                    <span>{labels[kind]}</span>
                    <span aria-hidden="true" className="text-muted-foreground tabular-nums">
                      {visibleCounts[kind]}
                    </span>
                  </label>
                ))}
                {roomLabels.length ? (
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={includeRooms}
                      onCheckedChange={(checked) => setIncludeRooms(checked === true)}
                    />
                    <span>{t('tabStripSearch.rooms', 'Rooms')}</span>
                    <span aria-hidden="true" className="text-muted-foreground tabular-nums">
                      {roomLabels.length}
                    </span>
                  </label>
                ) : null}
              </fieldset>
              {showTreeScope && kinds.has('web') ? (
                <BrowserTabTreeActionScopeSelect scope={scope} onScopeChange={setScope} />
              ) : null}
              {selectedCount === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t(
                    'browser.tabActions.noSelectedTabs',
                    'No tabs match the selected types and scope.'
                  )}
                </p>
              ) : null}
              {stage.kind === 'failed' ? (
                <p role="alert" className="text-sm text-destructive">
                  {t('browser.tabActions.couldNotSuggest', 'Could not suggest tab names.')}
                </p>
              ) : null}
            </div>
          ) : null}
          {working ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              {stage.kind === 'generate'
                ? t(
                    'browser.tabActions.generating',
                    'Suggesting names · {{done}} of {{total}} tabs',
                    { done: stage.done, total: stage.total }
                  )
                : t('browser.tabActions.applying', 'Applying names…')}
            </p>
          ) : null}
          {reviewing ? (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">
                {selectedNames
                  ? t(
                      'browser.tabActions.review',
                      'Review the suggested names before applying them.'
                    )
                  : t('browser.tabActions.noNamesSelected', 'No suggested names selected.')}
              </p>
              <ul className="scrollbar-sleek max-h-60 divide-y divide-border overflow-auto rounded-md border border-border">
                {stage.suggestions.map(({ candidate, name, reason }) => (
                  <li key={candidate.key} className="flex items-start gap-2 px-3 py-2 text-sm">
                    {name ? (
                      <Checkbox
                        className="mt-0.5"
                        checked={!excluded.has(candidate.key)}
                        aria-label={t(
                          'browser.tabActions.includeName',
                          'Rename {{title}} to {{name}}',
                          { title: candidate.title, name }
                        )}
                        onCheckedChange={(checked) =>
                          setExcluded((before) => {
                            const next = new Set(before)
                            if (checked === true) {
                              next.delete(candidate.key)
                            } else {
                              next.add(candidate.key)
                            }
                            return next
                          })
                        }
                      />
                    ) : null}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <WorkspaceTabNameField
                        title={candidate.title}
                        name={names[candidate.key] ?? name}
                        editable={editableSuggestions}
                        onChange={(value) =>
                          setNames((previous) => ({ ...previous, [candidate.key]: value }))
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        {[
                          labels[candidate.kind],
                          actualScope === 'tree' && candidate.kind === 'web'
                            ? candidate.workspaceName
                            : null,
                          reason ? reasons[reason] : null
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </li>
                ))}
                {includeRooms
                  ? roomLabels.map((room) => (
                      <WorkspaceRoomNameField
                        key={room.id}
                        title={room.title}
                        name={roomEdits[room.id] ?? room.title}
                        onChange={(name) =>
                          setRoomEdits((previous) => ({ ...previous, [room.id]: name }))
                        }
                      />
                    ))
                  : null}
              </ul>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={stage.kind === 'apply'}
              onClick={onClose}
            >
              {t('browser.tabActions.cancel', 'Cancel')}
            </Button>
            <Button
              ref={primary}
              type="submit"
              size="sm"
              disabled={working || (reviewing ? selectedNames === 0 : selectedCount === 0)}
            >
              {reviewing
                ? t('browser.tabActions.applyNames', 'Apply names')
                : t('browser.tabActions.suggestNames', 'Suggest names')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
