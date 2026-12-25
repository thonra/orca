import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { activateBrowserPagePaletteResult } from '@/lib/browser/palette/browser-page-palette-activation'
import type { BrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-model'
import { readBrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-page-actions'
import { useAppStore } from '@/store'

export function BrowserTabReviewViewButton({
  page,
  title,
  busy,
  onViewed,
  onFailed
}: {
  page: BrowserTabTreePage
  title: string
  busy: boolean
  onViewed: () => void
  onFailed: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      aria-label={t('browser.organize.viewTitle', 'View tab {{title}}', { title })}
      type="button"
      size="xs"
      variant="ghost-inset"
      disabled={busy}
      onClick={() => {
        if (
          readBrowserTabTreePage(useAppStore.getState(), page) &&
          activateBrowserPagePaletteResult(page).status === 'activated'
        ) {
          onViewed()
        } else {
          onFailed()
        }
      }}
    >
      {t('browser.organize.view', 'View tab')}
    </Button>
  )
}
