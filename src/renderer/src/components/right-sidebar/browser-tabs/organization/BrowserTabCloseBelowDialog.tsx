import { useEffect, useRef, useState } from 'react'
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
import type {
  BrowserTabTreePage,
  BrowserTabTreePinTarget
} from '@/lib/browser/tab-tree/browser-tab-tree-model'
import {
  applyBrowserTabCloseBelow,
  previewBrowserTabCloseBelow,
  type BrowserTabCloseBelowPreview
} from '@/lib/browser/tab-tree/organization/browser-tab-close-below'
import {
  restoreBrowserOrganizationPages,
  saveBrowserOrganizationBatch,
  type ClosedOrganizationPage
} from '@/lib/browser/tab-tree/organization/browser-tab-organization-recovery'

export function BrowserTabCloseBelowDialog({
  anchor,
  scope,
  onClose,
  returnFocus
}: {
  anchor: BrowserTabTreePage
  scope?: BrowserTabTreePinTarget | null
  onClose: () => void
  returnFocus: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const work = useRef<AbortController | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState<BrowserTabCloseBelowPreview | null>(null)
  const [pending, setPending] = useState<'preview' | 'close' | null>('preview')
  const [closedCount, setClosedCount] = useState<number | null>(null)
  const [closed, setClosed] = useState<ClosedOrganizationPage[]>([])
  const [restoreFailed, setRestoreFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    work.current = controller
    void previewBrowserTabCloseBelow({ anchor, treeScope: scope }, controller.signal)
      .catch(() => null)
      .then((result) => {
        if (!controller.signal.aborted) {
          setPreview(result)
          setPending(null)
        }
      })
    return () => work.current?.abort()
  }, [anchor, scope])

  async function closeTabs(): Promise<void> {
    if (!preview || pending) {
      return
    }
    const controller = new AbortController()
    work.current = controller
    setPending('close')
    const { closed: results, skipped } = await applyBrowserTabCloseBelow(preview, controller.signal)
    if (results.length) {
      saveBrowserOrganizationBatch(preview.owner, results)
    }
    if (!controller.signal.aborted) {
      setPreview({ ...preview, skipped })
      setClosed(results)
      setClosedCount(results.length)
      setPending(null)
      back.current?.focus()
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && pending !== 'close') {
          onClose()
        }
      }}
    >
      <DialogContent
        size="list"
        busy={pending === 'close'}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          back.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('browser.tabTree.closeBelow', 'Close tabs below')}</DialogTitle>
          <DialogDescription>
            {t(
              'browser.tabTree.closeBelowDescription',
              'Only pages below this tab at the same level in its workspace are included.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="scrollbar-sleek max-h-[48dvh] space-y-3 overflow-y-auto">
          {pending === 'preview' || pending === 'close' ? (
            <p role="status" className="text-sm text-muted-foreground">
              {pending === 'preview'
                ? t('browser.organize.reading', 'Reading pages…')
                : t('browser.tabTree.closingPages', 'Closing pages…')}
            </p>
          ) : closedCount !== null ? (
            <div role="status" className="space-y-1 text-sm">
              <p>{t('browser.organize.closedCount', 'Closed {{count}}', { count: closedCount })}</p>
              {closedCount > closed.length && (
                <p>
                  {t('browser.organize.reopenedCount', 'Reopened {{count}}', {
                    count: closedCount - closed.length
                  })}
                </p>
              )}
            </div>
          ) : preview?.pages.length ? (
            <section>
              <h4 className="text-sm font-semibold">
                {t('browser.organize.plannedCloseCount', 'Close · {{count}}', {
                  count: preview.pages.length
                })}
              </h4>
              <ul className="divide-y divide-border">
                {preview.pages.map(({ page, url, observation }) => (
                  <li className="truncate py-2 text-sm" key={page.pageId} title={url}>
                    {page.title || url}
                    {!observation && (
                      <span className="ms-2 text-xs text-muted-foreground">
                        {t('browser.organize.unloaded', 'Not loaded')}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : !preview ? (
            <p role="alert" className="text-sm text-destructive">
              {t('browser.organize.previewError', 'Could not generate a preview. Try again.')}
            </p>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {t('browser.tabTree.noPagesToClose', 'No pages available to close.')}
            </p>
          )}
          {!pending && preview && (
            <BrowserTabExclusions
              entries={preview.skipped}
              order={preview.order}
              onClose={onClose}
            />
          )}
        </div>
        {restoreFailed && (
          <p role="alert" className="text-sm text-destructive">
            {t(
              'browser.organize.reopenError',
              'Some pages could not reopen in their original workspace and profile.'
            )}
          </p>
        )}
        <DialogFooter>
          <Button ref={back} variant="ghost" disabled={pending === 'close'} onClick={onClose}>
            {closedCount === null
              ? t('browser.organize.cancel', 'Cancel')
              : t('browser.organize.done', 'Done')}
          </Button>
          {closedCount === null && Boolean(preview?.pages.length) && (
            <Button
              variant="destructive"
              disabled={pending !== null}
              onClick={() => void closeTabs()}
            >
              {t('browser.organize.closeCount', 'Close {{count}}', {
                count: preview?.pages.length ?? 0
              })}
            </Button>
          )}
          {preview && closed.length > 0 && (
            <Button
              variant="secondary"
              disabled={pending !== null}
              onClick={async () => {
                setPending('close')
                const remaining = await restoreBrowserOrganizationPages(closed)
                setPending(null)
                setClosed(remaining)
                setRestoreFailed(remaining.length > 0)
                saveBrowserOrganizationBatch(preview.owner, remaining)
              }}
            >
              {t('browser.organize.reopen', 'Reopen {{count}}', { count: closed.length })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
