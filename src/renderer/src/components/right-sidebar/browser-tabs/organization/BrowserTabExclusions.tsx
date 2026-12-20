import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { activateBrowserPagePaletteResult } from '@/lib/browser/palette/browser-page-palette-activation'
import { browserTabTreeActionPageKey } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import { readBrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-page-actions'
import type { PageExclusion } from '@/lib/browser/tab-tree/organization/browser-tab-organization'
import { useAppStore } from '@/store'

// Page titles and URL paths can mirror an edit, even on a skipped tab.
export function reviewLabel(
  page: PageExclusion['page'],
  order: ReadonlyMap<string, number>,
  fallback: string
): string {
  const url = URL.parse(page.url)
  const origin =
    url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : fallback
  return `#${order.get(browserTabTreeActionPageKey(page))} · ${origin}`
}

export function BrowserTabExclusions({
  entries,
  order,
  onClose,
  showWorkspace = false,
  busy = false
}: {
  entries: PageExclusion[]
  order: ReadonlyMap<string, number>
  onClose: () => void
  showWorkspace?: boolean
  busy?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [failed, setFailed] = useState<string>()
  if (!entries.length) {
    return null
  }
  const reasons = {
    edits: t('browser.organize.edits', 'Input changed and may be unsaved'),
    post: t('browser.organize.post', 'Reopening could lose a form submission'),
    frames: t('browser.organize.frames', 'Cannot verify input in embedded frames'),
    guest: t('browser.organize.guest', 'Cannot verify the live page or form state'),
    protected: t(
      'browser.organize.protected',
      'Browser protection is active, such as media playback'
    ),
    controls: t(
      'browser.organize.controls',
      'Cannot rule out edits in controls or embedded content'
    ),
    ownership: t(
      'browser.organize.ownership',
      'Another device or unsupported workspace or profile'
    ),
    pinned: t('browser.organize.pinned', 'Tab or branch is pinned'),
    notes: t('browser.organize.notes', 'Has annotations'),
    parent: t('browser.organize.parent', 'Has child tabs'),
    grouped: t('browser.organize.alreadyGrouped', 'Already grouped or nested'),
    permission: t('browser.organize.permission', 'Agent Browser Use is disabled'),
    unloaded: t('browser.organize.unloaded', 'Not loaded'),
    load: t('browser.organize.loadFailed', 'Still loading or failed to load'),
    unavailable: t('browser.organize.unavailable', 'Page inspection unavailable'),
    partial: t('browser.organize.partial', 'Incomplete page sample'),
    empty: t('browser.organize.empty', 'No readable text to compare'),
    changed: t('browser.organize.changed', 'Page or related tabs changed. Preview again.'),
    failed: t('browser.organize.failed', 'Could not apply this change')
  }
  const actions = {
    duplicates: t('browser.organize.duplicates', 'Deduplicate pages'),
    obsolete: t('browser.organize.obsolete', 'Close obsolete pages'),
    topics: t('browser.organize.topics', 'Group by topic'),
    below: t('browser.tabTree.closeBelow', 'Close tabs below')
  }
  const label = (page: PageExclusion['page']) =>
    reviewLabel(page, order, t('browser.organize.untitled', 'Untitled tab'))
  const byAction = Map.groupBy(entries, (entry) => entry.action)
  return (
    <>
      {Array.from(byAction, ([action, rows]) => {
        const skipped = rows.filter((row) => row.reason !== 'noMatch')
        const unmatched = rows.filter((row) => row.reason === 'noMatch')
        return (
          <section className="space-y-1" key={action}>
            {action !== 'below' && <h4 className="text-sm font-semibold">{actions[action]}</h4>}
            {skipped.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {t('browser.organize.excluded', 'Skipped · {{count}}', { count: skipped.length })}
              </p>
            )}
            <ul className="divide-y divide-border">
              {skipped.map(({ page, reason }) => {
                const key = browserTabTreeActionPageKey(page)
                return (
                  <li key={key} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{label(page)}</p>
                      {showWorkspace && (
                        <p className="truncate text-xs text-muted-foreground">
                          {page.workspaceName}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {reason !== 'noMatch' && reasons[reason]}
                      </p>
                      {failed === key && (
                        <p role="alert" className="text-xs text-destructive">
                          {t('browser.organize.viewFailed', 'Tab unavailable. Preview again.')}
                        </p>
                      )}
                    </div>
                    <Button
                      aria-label={t('browser.organize.viewTitle', 'View tab {{title}}', {
                        title: label(page)
                      })}
                      type="button"
                      size="xs"
                      variant="ghost-inset"
                      disabled={busy}
                      onClick={() => {
                        if (
                          readBrowserTabTreePage(useAppStore.getState(), page) &&
                          activateBrowserPagePaletteResult(page).status === 'activated'
                        ) {
                          onClose()
                        } else {
                          setFailed(key)
                        }
                      }}
                    >
                      {t('browser.organize.view', 'View tab')}
                    </Button>
                  </li>
                )
              })}
            </ul>
            {unmatched.length > 0 && (
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="ghost-muted-inset" size="xs" className="group">
                    <ChevronRight className="size-3 group-data-[state=open]:rotate-90" />
                    {t('browser.organize.unmatched', 'No match · {{count}}', {
                      count: unmatched.length
                    })}
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="space-y-1 ps-3 text-xs text-muted-foreground">
                    {unmatched.map(({ page }) => (
                      <li className="truncate" key={browserTabTreeActionPageKey(page)}>
                        {label(page)}
                        {showWorkspace && ` · ${page.workspaceName}`}
                      </li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            )}
          </section>
        )
      })}
    </>
  )
}
