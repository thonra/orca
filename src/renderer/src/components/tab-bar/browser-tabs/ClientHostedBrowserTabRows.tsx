import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '../../../store/index'
import type { ClientHostedBrowserRow } from '../../../../../shared/browser/client-hosting/client-hosted-browser-rows'
import {
  selectClientHostedBrowserRow,
  useActiveClientHostedBrowserRowId
} from '@/runtime/browser/client-hosting/client-hosted-browser-row-state'
import { closeClientHostedBrowserRow } from '../../../runtime/browser/closing/client-hosted-browser-row-close'
import ClientHostedBrowserTab from './ClientHostedBrowserTab'

export function activateClientHostedBrowserTab(
  worktreeId: string,
  groupId: string,
  groupActiveTabId: string | null,
  browserPageId: string
): void {
  useAppStore.getState().focusGroup(worktreeId, groupId)
  selectClientHostedBrowserRow({
    worktreeId,
    browserPageId,
    groupId,
    groupActiveTabIdAtSelection: groupActiveTabId
  })
}

/** Append paired-client pages outside persisted tab ordering so they cannot acquire drag/pin/group ownership. */
export default function ClientHostedBrowserTabRows({
  rows,
  worktreeId,
  groupId,
  groupActiveTabId,
  includeTopTabBorder
}: {
  rows: readonly ClientHostedBrowserRow[]
  worktreeId: string
  groupId: string
  groupActiveTabId: string | null
  includeTopTabBorder: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const activeRowId = useActiveClientHostedBrowserRowId({ worktreeId, groupId, groupActiveTabId })
  if (rows.length === 0) {
    return null
  }

  return (
    <>
      {rows.map((row, index) => (
        <ClientHostedBrowserTab
          key={row.browserPageId}
          row={row}
          isActive={activeRowId === row.browserPageId}
          hasTabsToRight={index < rows.length - 1}
          includeTopTabBorder={includeTopTabBorder}
          onActivate={() =>
            activateClientHostedBrowserTab(worktreeId, groupId, groupActiveTabId, row.browserPageId)
          }
          onClose={() => {
            void closeClientHostedBrowserRow({
              worktreeId,
              browserPageId: row.browserPageId
            }).catch((error: unknown) => {
              // Report refused closes visibly because this host has no other handle on the remote page.
              toast.error(
                t(
                  'browser.clientHosted.hostRowCloseFailed',
                  "Couldn't close this page. The device hosting it may be busy — try again."
                )
              )
              console.error('Failed to close client-hosted browser page:', error)
            })
          }}
        />
      ))}
    </>
  )
}
