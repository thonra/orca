import { useRef, useState, type ReactElement } from 'react'
import { Link2, RotateCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { toDisplayUrl } from '@/components/browser-pane/describe-page/browser-page-url-display'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { openKeyboardContextMenu } from '@/components/ui/keyboard-context-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  closeBrowserTabTreePage,
  readBrowserTabTreePage,
  reloadBrowserTabTreePage
} from '@/lib/browser/tab-tree/browser-tab-tree-page-actions'
import type {
  BrowserTabTreePage,
  BrowserTabTreePinTarget
} from '@/lib/browser/tab-tree/browser-tab-tree-model'
import { hasBrowserTabsBelow } from '@/lib/browser/tab-tree/organization/browser-tab-close-below'
import { BrowserTabCloseBelowDialog } from './organization/BrowserTabCloseBelowDialog'

export function BrowserTabTreePageMenu({
  node,
  scope,
  children
}: {
  node: BrowserTabTreePage
  scope?: BrowserTabTreePinTarget | null
  children: ReactElement
}): React.JSX.Element {
  const t = useTranslate()
  const trigger = useRef<HTMLButtonElement>(null)
  const tree = useRef<HTMLElement | null>(null)
  const interactedOutside = useRef(false)
  const openingCloseBelow = useRef(false)
  const [canCloseBelow, setCanCloseBelow] = useState(false)
  const [closeBelowAnchor, setCloseBelowAnchor] = useState<BrowserTabTreePage | null>(null)
  const hasUrl = Boolean(toDisplayUrl(node.url))

  function restoreTreeFocus(): void {
    const destination =
      trigger.current ??
      tree.current?.querySelector<HTMLElement>('button[aria-current]') ??
      tree.current?.querySelector<HTMLElement>('button[aria-haspopup="menu"]') ??
      tree.current
    destination?.focus({ preventScroll: true })
  }

  function run(action: 'close' | 'reload' | 'copy'): void {
    const state = useAppStore.getState()
    const page = readBrowserTabTreePage(state, node)
    if (!page) {
      toast.error(t('browser.tabTree.unavailable', 'Browser tab is no longer available'))
      return
    }
    if (action === 'close') {
      closeBrowserTabTreePage(state, page, restoreTreeFocus)
      return
    }
    const url = toDisplayUrl(page.url)
    if (!url) {
      return
    }
    if (action === 'reload') {
      void reloadBrowserTabTreePage(state, page).catch(() => {
        toast.error(t('browser.tabTree.reloadFailed', 'Could not reload the page'))
      })
    } else {
      void window.api.ui.writeClipboardText(url).catch(() => {
        toast.error(t('browser.tabTree.copyLinkFailed', 'Could not copy the link'))
      })
    }
  }

  return (
    <>
      <ContextMenu
        onOpenChange={(open) => {
          if (open) {
            tree.current = trigger.current?.closest<HTMLElement>('[data-browser-tab-tree]') ?? null
            interactedOutside.current = false
            openingCloseBelow.current = false
            setCanCloseBelow(hasBrowserTabsBelow({ anchor: node, treeScope: scope }))
          }
        }}
      >
        <ContextMenuTrigger
          asChild
          ref={trigger}
          aria-haspopup="menu"
          aria-keyshortcuts="Shift+F10"
          onKeyDown={openKeyboardContextMenu}
        >
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent
          onInteractOutside={() => {
            interactedOutside.current = true
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (
              !openingCloseBelow.current &&
              !interactedOutside.current &&
              !useAppStore.getState().pinnedTabCloseConfirm
            ) {
              restoreTreeFocus()
            }
          }}
        >
          <ContextMenuItem onSelect={() => run('close')}>
            <X aria-hidden />
            {t('browser.tabTree.closePage', 'Close Page')}
          </ContextMenuItem>
          <ContextMenuItem
            disabled={!canCloseBelow}
            onSelect={() => {
              openingCloseBelow.current = true
              setCloseBelowAnchor(node)
            }}
          >
            <X aria-hidden />
            {t('browser.tabTree.closeBelow', 'Close tabs below')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!hasUrl} onSelect={() => run('reload')}>
            <RotateCw aria-hidden />
            {t('auto.components.browser.pane.BrowserPane.0e080d820e', 'Reload')}
          </ContextMenuItem>
          <ContextMenuItem disabled={!hasUrl} onSelect={() => run('copy')}>
            <Link2 aria-hidden />
            {t('browser.tabTree.copyLink', 'Copy Link')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {closeBelowAnchor && (
        <BrowserTabCloseBelowDialog
          anchor={closeBelowAnchor}
          scope={scope}
          onClose={() => setCloseBelowAnchor(null)}
          returnFocus={restoreTreeFocus}
        />
      )}
    </>
  )
}
