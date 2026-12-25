import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { BrowserTabExclusions } from './BrowserTabExclusions'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabTreeActionScope } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import type { BrowserTabTreePinTarget } from '@/lib/browser/tab-tree/browser-tab-tree-model'
import {
  applyBrowserTabOrganization,
  previewBrowserTabOrganization,
  type BrowserTabOrganizationPreview
} from '@/lib/browser/tab-tree/organization/browser-tab-organization'
import {
  selectBrowserTabOrganization,
  type BrowserTabOrganizationClose,
  type BrowserTabOrganizationOperation
} from '@/lib/browser/tab-tree/organization/browser-tab-organization-plan'
import {
  readBrowserOrganizationBatch,
  restoreBrowserOrganizationPages,
  saveBrowserOrganizationBatch
} from '@/lib/browser/tab-tree/organization/browser-tab-organization-recovery'
import { BrowserTabOrganizationOptions } from './BrowserTabOrganizationOptions'
import { BrowserTabOrganizationPreviewList } from './BrowserTabOrganizationPreviewList'

type ApplyResult = Awaited<ReturnType<typeof applyBrowserTabOrganization>>

export function BrowserTabOrganizationDialog({
  owner,
  showTreeScope,
  onClose,
  returnFocus
}: {
  owner: BrowserTabTreePinTarget
  showTreeScope: boolean
  onClose: () => void
  returnFocus?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [scope, setScope] = useState<BrowserTabTreeActionScope>('workspace')
  const [loadUnloaded, setLoadUnloaded] = useState(false)
  const [progress, setProgress] = useState<{
    phase: 'loading' | 'reading'
    checked: number
    total: number
  } | null>(null)
  const [operations, setOperations] = useState(
    () => new Set<BrowserTabOrganizationOperation>(['duplicates'])
  )
  const [plan, setPlan] = useState<BrowserTabOrganizationPreview | null>(null)
  const [chosen, setChosen] = useState<ReadonlySet<BrowserTabOrganizationClose>>(new Set())
  const [result, setResult] = useState<ApplyResult | null>(null)
  const [pending, setPending] = useState<'preview' | 'apply' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [recoverable, setRecoverable] = useState(() => readBrowserOrganizationBatch(owner))
  const [restored, setRestored] = useState<number | null>(null)
  const work = useRef<AbortController | null>(null)
  const primary = useRef<HTMLButtonElement>(null)
  const previewHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => () => work.current?.abort(), [])
  useEffect(() => {
    if (plan && !pending && !result) {
      previewHeading.current?.focus()
    }
  }, [pending, plan, result])

  const selection = plan && selectBrowserTabOrganization(plan, chosen)
  const closes = selection?.closes.length ?? 0
  const groups = selection?.groups.reduce((count, group) => count + group.members.length, 0) ?? 0
  const hasChanges = closes + groups > 0
  const confirmation = !hasChanges
    ? t('browser.organize.nothingChosen', 'Select pages to close')
    : closes
      ? groups
        ? t('browser.organize.closeAndGroup', 'Close {{closes}}, group {{groups}}', {
            closes,
            groups
          })
        : t('browser.organize.closeCount', 'Close {{count}}', { count: closes })
      : t('browser.organize.groupCount', 'Group {{count}}', { count: groups })

  async function restore(): Promise<void> {
    if (pending) {
      return
    }
    setPending('apply')
    const remaining = await restoreBrowserOrganizationPages(recoverable)
    setPending(null)
    const count = recoverable.length - remaining.length
    setRecoverable(remaining)
    saveBrowserOrganizationBatch(owner, remaining)
    setRestored(count)
    setError(
      remaining.length
        ? t(
            'browser.organize.reopenError',
            'Some pages could not reopen in their original workspace and profile.'
          )
        : null
    )
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (work.current || result || (plan ? !hasChanges : operations.size === 0)) {
      return
    }
    const controller = new AbortController()
    work.current = controller
    setPending(plan ? 'apply' : 'preview')
    setProgress(null)
    setError(null)
    try {
      if (selection) {
        const applied = await applyBrowserTabOrganization(selection, controller.signal)
        if (applied.closed.length) {
          saveBrowserOrganizationBatch(owner, applied.closed)
        }
        if (!controller.signal.aborted) {
          setResult(applied)
          setRecoverable(applied.closed)
          setRestored(null)
        }
      } else {
        const next = await previewBrowserTabOrganization(
          { owner, scope },
          operations,
          controller.signal,
          loadUnloaded
            ? (phase, checked, total) => setProgress({ phase, checked, total })
            : undefined
        )
        if (!controller.signal.aborted) {
          setPlan(next)
          // Duplicates can hold unsaved work, so someone has to choose each one.
          setChosen(new Set(next?.closes.filter(({ keep }) => !keep)))
          if (!next) {
            setError(
              t(
                'browser.organize.scopeChanged',
                'The workspace changed. Open Organize web tabs again.'
              )
            )
          }
        }
      }
    } catch {
      if (!controller.signal.aborted) {
        setError(
          plan
            ? t(
                'browser.organize.applyError',
                'Could not apply the preview. Generate a new preview to try again.'
              )
            : t('browser.organize.previewError', 'Could not generate a preview. Try again.')
        )
        if (plan) {
          setPlan(null)
        }
      }
    }
    if (work.current === controller) {
      work.current = null
    }
    if (!controller.signal.aborted) {
      setPending(null)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && pending !== 'apply') {
          onClose()
        }
      }}
    >
      <DialogContent
        size="list"
        busy={pending === 'apply'}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          primary.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocus) {
            event.preventDefault()
            returnFocus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('browser.organize.title', 'Organize web tabs')}</DialogTitle>
          <DialogDescription>
            {result
              ? t('browser.organize.resultDescription', 'Changes to the browser tree')
              : plan
                ? t(
                    'browser.organize.reviewDescription',
                    'Review the pages before applying these changes.'
                  )
                : t('browser.organize.description', 'Choose which changes to preview.')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col gap-4">
          {!result && !plan && (
            <BrowserTabOrganizationOptions
              scope={scope}
              onScopeChange={setScope}
              showTreeScope={showTreeScope}
              operations={operations}
              onOperationsChange={setOperations}
              loadUnloaded={loadUnloaded}
              onLoadUnloadedChange={setLoadUnloaded}
              busy={pending !== null}
            />
          )}
          {pending === 'preview' && progress && progress.total > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              {progress.phase === 'loading'
                ? t(
                    'browser.organize.prepareProgress',
                    'Preparing pages · {{checked}} of {{total}}',
                    progress
                  )
                : t(
                    'browser.organize.loadProgress',
                    'Checked {{checked}} of {{total}} pages',
                    progress
                  )}
            </p>
          )}
          {plan && selection && !result && (
            <BrowserTabOrganizationPreviewList
              plan={plan}
              groups={selection.groups}
              chosen={chosen}
              onChosenChange={setChosen}
              showWorkspace={scope === 'tree'}
              headingRef={previewHeading}
              onClose={onClose}
              busy={pending !== null}
            />
          )}
          {plan && result && (
            <div role="status" className="space-y-1 text-sm">
              {result.closed.length > 0 && (
                <p>
                  {t('browser.organize.closedCount', 'Closed {{count}}', {
                    count: result.closed.length
                  })}
                </p>
              )}
              {result.grouped > 0 && (
                <p>
                  {t('browser.organize.groupedCount', 'Grouped {{count}}', {
                    count: result.grouped
                  })}
                </p>
              )}
              <div className="scrollbar-sleek max-h-[48dvh] space-y-3 overflow-y-auto">
                <BrowserTabExclusions
                  entries={result.skipped}
                  order={plan.order}
                  showWorkspace={scope === 'tree'}
                  onClose={onClose}
                />
              </div>
            </div>
          )}
          {restored !== null && restored > 0 && (
            <p role="status" className="text-sm">
              {t('browser.organize.reopenedCount', 'Reopened {{count}}', { count: restored })}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter
            start={
              recoverable.length > 0 &&
              !plan && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending !== null}
                  onClick={restore}
                >
                  {t('browser.organize.reopen', 'Reopen {{count}}', { count: recoverable.length })}
                </Button>
              )
            }
          >
            {result ? (
              <>
                {recoverable.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending !== null}
                    onClick={restore}
                  >
                    {t('browser.organize.reopen', 'Reopen {{count}}', {
                      count: recoverable.length
                    })}
                  </Button>
                )}
                <Button type="button" autoFocus onClick={onClose}>
                  {t('browser.organize.done', 'Done')}
                </Button>
              </>
            ) : (
              <>
                {plan && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={pending !== null}
                    onClick={() => setPlan(null)}
                  >
                    {t('browser.organize.back', 'Back')}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending === 'apply'}
                  onClick={onClose}
                >
                  {t('browser.organize.cancel', 'Cancel')}
                </Button>
                {(!plan || hasChanges || plan.closes.length > 0) && (
                  <Button
                    ref={primary}
                    type="submit"
                    disabled={pending !== null || (plan ? !hasChanges : operations.size === 0)}
                  >
                    {pending === 'apply'
                      ? t('browser.organize.applying', 'Applying…')
                      : pending === 'preview' && progress?.phase === 'loading'
                        ? t('browser.organize.loadingPages', 'Loading unopened pages…')
                        : pending === 'preview'
                          ? t('browser.organize.reading', 'Reading pages…')
                          : plan
                            ? confirmation
                            : t('browser.organize.preview', 'Preview')}
                  </Button>
                )}
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
