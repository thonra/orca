import { describe, expect, it } from 'vitest'
import {
  browserTabDuplicateReason,
  planBrowserTabOrganization,
  selectBrowserTabOrganization,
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
    canCloseDuplicate: true,
    canGroup: true,
    obsoleteReason: null,
    ...overrides
  }
}

describe('browser tab organization close admission', () => {
  it('retains protected pages, URL variants, and other partitions while closing true duplicates', () => {
    const pinned = candidate('pinned', '/document', {
      canClose: false,
      canCloseDuplicate: false,
      canGroup: false
    })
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

describe('duplicates someone has to confirm', () => {
  const unverified = { canClose: false, textComplete: false }

  it('proposes pages with the same URL without proof that they are equal or unedited', () => {
    const plan = planBrowserTabOrganization(
      [
        candidate('live-feed', '', { ...unverified, text: 'Rank 2' }),
        candidate('live-feed-copy', '/', { ...unverified, text: 'Rank 1' }),
        candidate('search', '/search?q=orbit', { ...unverified, text: null }),
        candidate('search-copy', '/search?q=orbit', { ...unverified, text: null })
      ],
      new Set(['duplicates'])
    )
    expect(
      plan.closes.map(({ candidate: page, keep, textDiffers }) => [
        page.page.pageId,
        keep?.page.pageId,
        textDiffers
      ])
    ).toEqual([
      ['live-feed-copy', 'live-feed', true],
      ['search-copy', 'search', false]
    ])
    expect(selectBrowserTabOrganization(plan, new Set()).closes).toEqual([])
  })

  it('groups distinct pages, and a duplicate only while it stays open', () => {
    const plan = planBrowserTabOrganization(
      [
        candidate('orbit', '/orbit'),
        candidate('orbit-copy', '/orbit'),
        candidate('launch', '/launch', { text: 'Orbital mechanics for launch windows' }),
        candidate('garden', '/garden', { text: 'Pollinator garden planting calendar' }),
        candidate('garden-copy', '/garden', { text: 'Pollinator garden planting calendar' })
      ],
      new Set(['duplicates', 'topics'])
    )
    const members = ({ groups }: typeof plan): string[][] =>
      groups.map((group) => group.members.map(({ page }) => page.pageId))
    expect(members(plan)).toEqual([['orbit', 'launch', 'orbit-copy']])
    expect(members(selectBrowserTabOrganization(plan, new Set(plan.closes)))).toEqual([
      ['orbit', 'launch']
    ])
  })

  it('closes an unloaded copy before a loaded one, but not one from another profile', () => {
    const unloaded = {
      canClose: false,
      caution: 'unloaded',
      partitionId: null,
      text: null
    } as const
    const otherProfile = candidate('other-profile', '/guide', unloaded)
    otherProfile.page.sessionProfileId = 'shared-login'
    const plan = planBrowserTabOrganization(
      [
        candidate('loaded', '/guide'),
        candidate('unloaded', '/guide', unloaded),
        otherProfile,
        candidate('restored', '/notes', unloaded),
        candidate('restored-too', '/notes', unloaded)
      ],
      new Set(['duplicates'])
    )
    expect(
      plan.closes.map(({ candidate: page, keep }) => [page.page.pageId, keep?.page.pageId])
    ).toEqual([
      ['unloaded', 'loaded'],
      ['restored-too', 'restored']
    ])
  })

  it('keeps the copy that may hold unsaved work, and never proposes one with user input', () => {
    const typed = { ...unverified, canCloseDuplicate: false }
    const plan = planBrowserTabOrganization(
      [
        candidate('clean', '/form', {
          page: { ...candidate('clean', '/form').page, active: true }
        }),
        candidate('changed-fields', '/form', { ...unverified, caution: 'fields' }),
        candidate('typed', '/draft', typed),
        candidate('typed-too', '/draft', typed)
      ],
      new Set(['duplicates'])
    )
    expect(
      plan.closes.map(({ candidate: page, keep }) => [page.page.pageId, keep?.page.pageId])
    ).toEqual([['clean', 'changed-fields']])
    expect([...plan.sameUrl].map(({ page }) => page.pageId)).toEqual([
      'typed',
      'typed-too',
      'changed-fields',
      'clean'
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
    ['/mirror', approved, true, blocked, true],
    ['/mirror', approved, false, approved, false],
    ['/mirror', approved, true, approved, false]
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

  it('requires the same navigation evidence and body when controls were omitted', () => {
    const navigation = { textComplete: false, navigationFingerprint: 'a'.repeat(64) }
    const keep = candidate('keep', '/document', navigation)
    const matching = candidate('matching', '/mirror', navigation)
    const changedButton = candidate('changed-button', '/button', {
      ...navigation,
      navigationFingerprint: 'b'.repeat(64)
    })
    const unknownControls = candidate('unknown', '/controls', { textComplete: false })
    const changedBody = candidate('changed-body', '/body', { ...navigation, text: blocked })
    const plan = planBrowserTabOrganization(
      [keep, matching, changedButton, unknownControls, changedBody],
      new Set(['duplicates'])
    )
    expect(plan.closes.map(({ candidate: close }) => close.page.pageId)).toEqual(['matching'])
  })
})
