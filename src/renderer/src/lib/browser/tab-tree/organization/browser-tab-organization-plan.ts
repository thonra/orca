import type { BrowserTabTreePage } from '../browser-tab-tree-model'

export type BrowserTabOrganizationOperation = 'duplicates' | 'obsolete' | 'topics'
export type BrowserTabObsoleteReason = 'empty-redirect' | 'expired-interstitial'

export type BrowserTabOrganizationCandidate = {
  page: BrowserTabTreePage
  committedUrl: string
  documentRevision: string
  text: string | null
  textComplete: boolean
  partitionId: string
  canClose: boolean
  canGroup: boolean
  obsoleteReason: BrowserTabObsoleteReason | null
}

export type BrowserTabOrganizationClose = {
  candidate: BrowserTabOrganizationCandidate
  reason: 'same-url' | 'same-content' | BrowserTabObsoleteReason
  keep?: BrowserTabOrganizationCandidate
}

export type BrowserTabOrganizationGroup = {
  title: string
  members: BrowserTabOrganizationCandidate[]
}

export type BrowserTabOrganizationPlan = {
  closes: BrowserTabOrganizationClose[]
  groups: BrowserTabOrganizationGroup[]
}

type ComparablePage = {
  candidate: BrowserTabOrganizationCandidate
  url: URL | undefined
  profile: string
  body: string
  numericContent: string
  shingles: Set<string>
}

const MIN_READABLE_WORDS = 24
const SHINGLE_WORDS = 5

function words(text: string): string[] {
  return (
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}

function comparable(candidate: BrowserTabOrganizationCandidate): ComparablePage {
  let url: URL | undefined
  try {
    const parsed = new URL(candidate.committedUrl)
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password
    ) {
      url = parsed
    }
  } catch {
    // Non-web pages never participate in duplicate detection.
  }
  const bodyWords = words(candidate.text ?? '')
  const shingles = new Set<string>()
  if (candidate.textComplete && bodyWords.length >= MIN_READABLE_WORDS) {
    for (let i = 0; i <= bodyWords.length - SHINGLE_WORDS; i += 1) {
      shingles.add(bodyWords.slice(i, i + SHINGLE_WORDS).join(' '))
    }
  }
  const { page } = candidate
  return {
    candidate,
    url,
    profile: JSON.stringify([
      candidate.partitionId,
      page.executionHostId ?? null,
      page.browserRuntimeEnvironmentId ?? null,
      page.sessionProfileId ?? null,
      page.sessionPartition ?? null
    ]),
    body: bodyWords.join(' '),
    numericContent: (candidate.text?.normalize('NFKC').match(/\d+(?:[.,:/-]\d+)*/gu) ?? []).join(
      ' '
    ),
    shingles
  }
}

function sameBody(a: ComparablePage, b: ComparablePage): boolean {
  if (a.shingles.size === 0 || b.shingles.size === 0 || a.numericContent !== b.numericContent) {
    return false
  }
  if (a.body === b.body) {
    return true
  }
  const maxSize = Math.max(a.shingles.size, b.shingles.size)
  if (Math.min(a.shingles.size, b.shingles.size) < maxSize * 0.94) {
    return false
  }
  let shared = 0
  for (const shingle of a.shingles) {
    shared += Number(b.shingles.has(shingle))
  }
  return shared >= maxSize * 0.94
}

export function browserTabDuplicateReason(
  a: BrowserTabOrganizationCandidate,
  b: BrowserTabOrganizationCandidate
): 'same-url' | 'same-content' | null {
  return duplicateReason(comparable(a), comparable(b))
}

function duplicateReason(a: ComparablePage, b: ComparablePage): 'same-url' | 'same-content' | null {
  if (!a.url || !b.url || a.profile !== b.profile || a.url.origin !== b.url.origin) {
    return null
  }
  if (a.url.href === b.url.href) {
    // A shared URL can still render different documents, including different signed-in views.
    return a.body &&
      b.body &&
      ((a.body === b.body && a.numericContent === b.numericContent) || sameBody(a, b))
      ? 'same-url'
      : null
  }
  if (
    a.url.search ||
    b.url.search ||
    a.url.hash ||
    b.url.hash ||
    /[?#]/u.test(a.url.href + b.url.href)
  ) {
    return null
  }
  return sameBody(a, b) ? 'same-content' : null
}

const TOPIC_STOP_WORDS = new Set(
  'about all also and are been can could for from has have how into may more new not of on or our page that the their them there these they this to use was were what when where which who will with would your'.split(
    ' '
  )
)

function topicPhrases(text: string): Map<string, string> {
  const phrases = new Map<string, string>()
  const tokens = (text.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 200)
  const normalized = tokens.map((token) => token.toLowerCase())
  for (const length of [3, 2]) {
    const seen = new Set<string>()
    for (let i = 0; i <= normalized.length - length; i += 1) {
      const phrase = normalized.slice(i, i + length)
      if (
        phrase.some((word) => word.length < 3 || TOPIC_STOP_WORDS.has(word) || /\d/u.test(word))
      ) {
        continue
      }
      const key = phrase.join(' ')
      if (!phrases.has(key) && (i < 15 || seen.has(key))) {
        const title = tokens.slice(i, i + length).join(' ')
        phrases.set(key, title.charAt(0).toUpperCase() + title.slice(1))
      }
      seen.add(key)
    }
  }
  return phrases
}

function planTopicGroups(pages: readonly ComparablePage[]): BrowserTabOrganizationGroup[] {
  const topics = new Map<string, BrowserTabOrganizationGroup>()
  for (const { candidate, profile } of pages) {
    if (!candidate.canGroup || !candidate.text) {
      continue
    }
    const { page } = candidate
    for (const [phrase, title] of topicPhrases(candidate.text)) {
      const key = JSON.stringify([
        profile,
        page.worktreeId,
        page.worktreeInstanceId ?? null,
        phrase
      ])
      const group = topics.get(key)
      if (group) {
        group.members.push(candidate)
      } else {
        topics.set(key, { title, members: [candidate] })
      }
    }
  }

  const groups: BrowserTabOrganizationGroup[] = []
  const grouped = new Set<BrowserTabOrganizationCandidate>()
  const choices = [...topics.values()].sort(
    (a, b) => b.members.length - a.members.length || b.title.length - a.title.length
  )
  for (const { title, members } of choices) {
    const available = members.filter((member) => !grouped.has(member))
    if (available.length >= 2) {
      groups.push({ title, members: available })
      for (const member of available) {
        grouped.add(member)
      }
    }
  }
  return groups
}

export function planBrowserTabOrganization(
  candidates: readonly BrowserTabOrganizationCandidate[],
  operations: ReadonlySet<BrowserTabOrganizationOperation>
): BrowserTabOrganizationPlan {
  const closes: BrowserTabOrganizationClose[] = []
  const retained: ComparablePage[] = []
  const pages = candidates
    .map(comparable)
    .sort(
      (a, b) =>
        Number(a.candidate.canClose) - Number(b.candidate.canClose) ||
        Number(b.candidate.page.active) - Number(a.candidate.page.active)
    )
  for (const page of pages) {
    const { candidate } = page
    if (candidate.canClose && candidate.obsoleteReason && operations.has('obsolete')) {
      closes.push({ candidate, reason: candidate.obsoleteReason })
      continue
    }
    let duplicate: BrowserTabOrganizationClose | undefined
    if (candidate.canClose && !candidate.obsoleteReason && operations.has('duplicates')) {
      for (const keep of retained) {
        if (keep.candidate.obsoleteReason) {
          continue
        }
        const reason = duplicateReason(keep, page)
        if (reason) {
          duplicate = { candidate, keep: keep.candidate, reason }
          break
        }
      }
    }
    if (duplicate) {
      closes.push(duplicate)
    } else {
      retained.push(page)
    }
  }
  return { closes, groups: operations.has('topics') ? planTopicGroups(retained) : [] }
}
