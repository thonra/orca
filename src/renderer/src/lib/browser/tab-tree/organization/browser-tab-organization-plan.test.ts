import { describe, expect, it } from 'vitest'
import {
  browserTabDuplicateReason,
  planBrowserTabOrganization,
  type BrowserTabOrganizationCandidate
} from './browser-tab-organization-plan'

const BODY =
  'Orbital mechanics studies how gravity influences the trajectory of satellites. Engineers calculate orbital mechanics models with reliable measurements, compare predictions with the measurements, and refine navigation as the satellites travel.'

function candidate(
  pageId: string,
  path: string,
  overrides: Partial<BrowserTabOrganizationCandidate> = {}
): BrowserTabOrganizationCandidate {
  return {
    page: {
      pageId,
      workspaceId: 'browser-workspace',
      worktreeId: 'worktree',
      workspaceName: 'Workspace',
      title: pageId,
      url: `https://example.test${path}`,
      active: false,
      faviconUrl: null
    },
    committedUrl: `https://example.test${path}`,
    documentRevision: pageId,
    text: BODY,
    textComplete: true,
    partitionId: 'partition-a',
    canClose: true,
    canGroup: true,
    obsoleteReason: null,
    ...overrides
  }
}

describe('browser tab organization close admission', () => {
  it('retains protected pages, URL variants, and other partitions while closing true duplicates', () => {
    const pinned = candidate('pinned', '/document', { canClose: false, canGroup: false })
    const plan = planBrowserTabOrganization(
      [
        candidate('same-url', '/document'),
        candidate('mirror', '/mirror'),
        candidate('query', '/document?chapter=2'),
        candidate('fragment', '/document#chapter-2'),
        candidate('other-login', '/document', { partitionId: 'partition-b' }),
        candidate('unknown-expired', '/redirect', {
          canClose: false,
          obsoleteReason: 'expired-interstitial'
        }),
        candidate('verified-expired', '/expired', { obsoleteReason: 'expired-interstitial' }),
        pinned
      ],
      new Set(['duplicates', 'obsolete'])
    )
    expect(
      plan.closes.map(({ candidate: page, keep, reason }) => [
        page.page.pageId,
        keep?.page.pageId,
        reason
      ])
    ).toEqual([
      ['same-url', 'pinned', 'same-url'],
      ['mirror', 'pinned', 'same-content'],
      ['verified-expired', undefined, 'expired-interstitial']
    ])
  })
})

describe('browser tab organization content safety', () => {
  const prefix = Array.from(
    { length: 36 },
    (_, index) => `Record ${index} describes one stable event.`
  ).join(' ')
  const approved = `${prefix} Release approved.`
  const blocked = `${prefix} Release blocked.`

  it.each([
    ['/document', approved, true, blocked, true],
    ['/mirror', approved, true, blocked, true],
    ['/document', approved, false, approved, false],
    ['/document', approved, true, approved, false],
    ['/document', 'Payment is $100.', true, 'Payment is €100.', true]
  ] as const)(
    'keeps pages with different or incomplete readable text at %s',
    (path, keepText, keepComplete, incomingText, incomingComplete) => {
      const keep = candidate('keep', '/document', { text: keepText, textComplete: keepComplete })
      const incoming = candidate('incoming', path, {
        text: incomingText,
        textComplete: incomingComplete
      })
      expect({
        confirmation: browserTabDuplicateReason(incoming, keep),
        preview: planBrowserTabOrganization([keep, incoming], new Set(['duplicates'])).closes
      }).toEqual({ confirmation: null, preview: [] })
    }
  )
})
