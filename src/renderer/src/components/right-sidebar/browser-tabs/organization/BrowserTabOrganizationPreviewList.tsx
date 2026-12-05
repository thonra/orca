import type { RefObject } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabOrganizationPreview } from '@/lib/browser/tab-tree/organization/browser-tab-organization'
import type { BrowserTabOrganizationCandidate } from '@/lib/browser/tab-tree/organization/browser-tab-organization-plan'

function PageLabel({
  candidate,
  showWorkspace
}: {
  candidate: BrowserTabOrganizationCandidate
  showWorkspace: boolean
}): React.JSX.Element {
  const { page, committedUrl } = candidate
  return (
    <>
      <div className="truncate text-sm" title={committedUrl}>
        {page.title || committedUrl}
      </div>
      {showWorkspace && (
        <div className="truncate text-xs text-muted-foreground" title={page.workspaceName}>
          {page.workspaceName}
        </div>
      )}
    </>
  )
}

export function BrowserTabOrganizationPreviewList({
  plan,
  showWorkspace,
  headingRef
}: {
  plan: BrowserTabOrganizationPreview
  showWorkspace: boolean
  headingRef: RefObject<HTMLHeadingElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const reasons = {
    'same-url': t('browser.organize.sameUrl', 'Same URL'),
    'same-content': t('browser.organize.sameContent', 'Same readable content'),
    'empty-redirect': t('browser.organize.emptyRedirect', 'Empty page after a redirect'),
    'expired-interstitial': t('browser.organize.expiredInterstitial', 'Expired interstitial')
  }
  const groupedPages = plan.groups.reduce((count, group) => count + group.members.length, 0)
  return (
    <div className="min-h-0 space-y-2">
      <div className="scrollbar-sleek max-h-[48dvh] min-h-0 space-y-3 overflow-y-auto pe-1">
        <h3 ref={headingRef} tabIndex={-1} className="sr-only">
          {t('browser.organize.review', 'Proposed changes')}
        </h3>
        {!plan.closes.length && !groupedPages && (
          <p className="text-sm text-muted-foreground">
            {t('browser.organize.noChanges', 'No changes to apply.')}
          </p>
        )}
        {plan.closes.length > 0 && (
          <section aria-label={t('browser.organize.plannedCloses', 'Pages to close')}>
            <h4 className="text-sm font-semibold">
              {t('browser.organize.plannedCloseCount', 'Close · {{count}}', {
                count: plan.closes.length
              })}
            </h4>
            <ul className="divide-y divide-border">
              {plan.closes.map(({ candidate, reason, keep }) => (
                <li key={candidate.page.pageId} className="min-w-0 py-2">
                  <PageLabel candidate={candidate} showWorkspace={showWorkspace} />
                  <p className="text-xs text-muted-foreground">{reasons[reason]}</p>
                  {keep && (
                    <p className="truncate text-xs text-muted-foreground" title={keep.committedUrl}>
                      {t('browser.organize.keep', 'Keep {{title}}', {
                        title: keep.page.title || keep.committedUrl
                      })}
                      {showWorkspace && ` · ${keep.page.workspaceName}`}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {groupedPages > 0 && (
          <section aria-label={t('browser.organize.plannedGroups', 'Pages to group')}>
            <h4 className="text-sm font-semibold">
              {t('browser.organize.plannedGroupCount', 'Group · {{count}}', {
                count: groupedPages
              })}
            </h4>
            {plan.groups.map(({ title, members }) => (
              <div
                key={members[0].page.pageId}
                className="min-w-0 border-b border-border py-2 last:border-b-0"
              >
                <h5 className="truncate text-sm font-medium" title={title}>
                  {t('browser.organize.topicGroup', '{{title}} · {{count}}', {
                    title,
                    count: members.length
                  })}
                </h5>
                <ul className="border-s border-border ps-3">
                  {members.map((candidate) => (
                    <li key={candidate.page.pageId} className="py-0.5">
                      <PageLabel candidate={candidate} showWorkspace={showWorkspace} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        )}
      </div>
      {plan.unloaded > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('browser.organize.unloadedCount', 'Unloaded · {{count}}', { count: plan.unloaded })}
        </p>
      )}
      {plan.unavailable > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('browser.organize.unavailableCount', 'Could not inspect · {{count}}', {
            count: plan.unavailable
          })}
        </p>
      )}
      {plan.protectedPages > 0 && (
        <p className="text-xs text-muted-foreground">
          {t(
            'browser.organize.protectedActionsCount',
            'Protected from selected actions · {{count}}',
            {
              count: plan.protectedPages
            }
          )}
        </p>
      )}
    </div>
  )
}
