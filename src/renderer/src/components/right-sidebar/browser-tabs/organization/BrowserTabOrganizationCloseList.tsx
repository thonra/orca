// @protected-copy: explains what closing each page can lose.
import { useId, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabOrganizationClose } from '@/lib/browser/tab-tree/organization/browser-tab-organization-plan'
import { BrowserTabReviewViewButton } from './BrowserTabReviewViewButton'

type Choice = ReadonlySet<BrowserTabOrganizationClose>

export function BrowserTabOrganizationCloseList({
  closes,
  chosen,
  onChosenChange,
  showWorkspace,
  onClose,
  busy
}: {
  closes: readonly BrowserTabOrganizationClose[]
  chosen: Choice
  onChosenChange: (chosen: Choice) => void
  showWorkspace: boolean
  onClose: () => void
  busy: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [unavailable, setUnavailable] = useState<BrowserTabOrganizationClose>()
  const cautions = {
    fields: t(
      'browser.organize.cautionFields',
      'Fields on this page changed and may be unsaved, though the page may have changed them itself'
    ),
    unknown: t('browser.organize.cautionUnknown', 'Cannot tell whether you entered something here'),
    protected: t('browser.organize.cautionProtected', 'In use, such as media playback'),
    unloaded: t(
      'browser.organize.cautionUnloaded',
      'Not loaded, so Orca cannot check it for unsaved input'
    )
  }
  function explain({ reason, keep }: BrowserTabOrganizationClose): string {
    switch (reason) {
      case 'same-url':
        return keep?.page.active
          ? t(
              'browser.organize.sameUrlAsCurrent',
              'Same URL as the tab you are viewing, which stays open'
            )
          : t('browser.organize.sameUrlAsOther', 'Same URL as another tab, which stays open')
      case 'same-content':
        return t('browser.organize.sameContentAs', 'Same text as {{title}}, which stays open', {
          title: keep?.page.title || keep?.committedUrl
        })
      case 'empty-redirect':
        return t('browser.organize.emptyRedirect', 'Empty page after a redirect')
      case 'expired-interstitial':
        return t('browser.organize.expiredInterstitial', 'Expired interstitial')
    }
  }
  return (
    <section aria-label={t('browser.organize.plannedCloses', 'Pages to close')}>
      <h4 className="text-sm font-semibold">
        {t('browser.organize.chooseCloses', 'Choose pages to close')}
      </h4>
      <p className="text-xs text-muted-foreground">
        {t(
          'browser.organize.checkFirst',
          'Check a page before you select it. Orca cannot detect every kind of unsaved work.'
        )}
      </p>
      {closes.length > 1 && (
        <div className="flex min-h-7 items-center gap-2">
          <Checkbox
            id={`${id}-all`}
            checked={chosen.size === closes.length || (chosen.size > 0 && 'indeterminate')}
            disabled={busy}
            onCheckedChange={(checked) => onChosenChange(new Set(checked === true ? closes : []))}
          />
          <Label htmlFor={`${id}-all`} variant="dialog">
            {t('browser.organize.selectAll', 'Select all {{count}}', { count: closes.length })}
          </Label>
        </div>
      )}
      <ul className="divide-y divide-border">
        {closes.map((close, index) => {
          const { candidate, textDiffers } = close
          const { page, committedUrl, caution } = candidate
          const title = page.title || committedUrl
          const warnings = [
            close.keep && caution && cautions[caution],
            textDiffers &&
              t('browser.organize.textDiffers', 'Its text differs from the tab that stays open')
          ].filter((warning) => typeof warning === 'string')
          return (
            <li key={page.pageId} className="flex items-start gap-2 py-2">
              <Checkbox
                id={`${id}-${index}`}
                className="mt-px"
                aria-describedby={`${id}-${index}-details`}
                checked={chosen.has(close)}
                disabled={busy}
                onCheckedChange={(checked) => {
                  const next = new Set(chosen)
                  if (checked === true) {
                    next.add(close)
                  } else {
                    next.delete(close)
                  }
                  onChosenChange(next)
                }}
              />
              <div className="min-w-0 flex-1">
                <Label htmlFor={`${id}-${index}`} variant="dialog">
                  <span className="truncate" title={title}>
                    {title}
                  </span>
                </Label>
                <div id={`${id}-${index}-details`} className="text-xs text-muted-foreground">
                  <p className="truncate" title={committedUrl}>
                    {committedUrl.replace(/^https?:\/\//u, '')}
                  </p>
                  {showWorkspace && (
                    <p className="truncate" title={page.workspaceName}>
                      {page.workspaceName}
                    </p>
                  )}
                  <p>{explain(close)}</p>
                  {warnings.map((warning) => (
                    <p key={warning} className="flex gap-1 text-status-warning-text">
                      <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                      {warning}
                    </p>
                  ))}
                </div>
                {unavailable === close && (
                  <p role="alert" className="text-xs text-destructive">
                    {t('browser.organize.viewFailed', 'Tab unavailable. Preview again.')}
                  </p>
                )}
              </div>
              <BrowserTabReviewViewButton
                page={page}
                title={title}
                busy={busy}
                onViewed={onClose}
                onFailed={() => setUnavailable(close)}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}
