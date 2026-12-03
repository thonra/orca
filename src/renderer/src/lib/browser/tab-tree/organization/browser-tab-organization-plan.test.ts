import { describe, expect, it } from 'vitest'
import {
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
