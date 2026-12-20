import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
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
import { BrowserTabExclusions } from './BrowserTabExclusions'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabTreeActionScope } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import type { BrowserTabTreePinTarget } from '@/lib/browser/tab-tree/browser-tab-tree-model'
import {
  applyBrowserTabOrganization,
  previewBrowserTabOrganization,
  type BrowserTabOrganizationPreview
} from '@/lib/browser/tab-tree/organization/browser-tab-organization'
import type { BrowserTabOrganizationOperation } from '@/lib/browser/tab-tree/organization/browser-tab-organization-plan'
import {
  readBrowserOrganizationBatch,
  restoreBrowserOrganizationPages,
  saveBrowserOrganizationBatch
} from '@/lib/browser/tab-tree/organization/browser-tab-organization-recovery'
import { BrowserTabTreeActionScopeSelect } from '../BrowserTabTreeActionScopeSelect'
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
  const id = useId()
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

  const choices: { id: BrowserTabOrganizationOperation; label: string }[] = [
    { id: 'duplicates', label: t('browser.organize.duplicates', 'Deduplicate pages') },
    { id: 'obsolete', label: t('browser.organize.obsolete', 'Close obsolete pages') },
    { id: 'topics', label: t('browser.organize.topics', 'Group by topic') }
  ]
  const closes = plan?.closes.length ?? 0
  const groups = plan?.groups.reduce((count, group) => count + group.members.length, 0) ?? 0
  const hasChanges = closes + groups > 0
  const confirmation = closes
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
      if (plan) {
        const applied = await applyBrowserTabOrganization(plan, controller.signal)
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
            <fieldset disabled={pending !== null} className="space-y-3">
              {showTreeScope && (
                <BrowserTabTreeActionScopeSelect scope={scope} onScopeChange={setScope} />
              )}
              <div className="space-y-2">
                {choices.map((choice) => (
                  <div className="flex min-h-7 items-center gap-2" key={choice.id}>
                    <Checkbox
                      id={`${id}-${choice.id}`}
                      checked={operations.has(choice.id)}
                      disabled={pending !== null}
                      onCheckedChange={(checked) => {
                        setOperations((previous) => {
                          const next = new Set(previous)
                          if (checked === true) {
                            next.add(choice.id)
                          } else {
                            next.delete(choice.id)
                          }
                          return next
                        })
                      }}
                    />
                    <Label htmlFor={`${id}-${choice.id}`}>{choice.label}</Label>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {t(
                  'browser.organize.rules',
                  'Closing requires verified input and page state. Grouping keeps tabs open and can use partial text.'
                )}
              </p>
              <div className="flex min-h-7 items-center gap-2">
                <Checkbox
                  id={`${id}-load-unloaded`}
                  checked={loadUnloaded}
                  disabled={pending !== null}
                  onCheckedChange={(checked) => setLoadUnloaded(checked === true)}
                />
                <Label htmlFor={`${id}-load-unloaded`}>
                  {t('browser.organize.loadUnloaded', 'Load unopened pages before preview')}
                </Label>
              </div>
            </fieldset>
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
          {plan && !result && (
            <BrowserTabOrganizationPreviewList
              plan={plan}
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
                {(!plan || hasChanges) && (
                  <Button
                    ref={primary}
                    type="submit"
                    disabled={pending !== null || operations.size === 0}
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
