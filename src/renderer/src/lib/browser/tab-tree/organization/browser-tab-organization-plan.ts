import type { BrowserTabTreePage } from '../browser-tab-tree-model'
import type { DuplicateCaution } from './browser-tab-organization-protection'

export type BrowserTabOrganizationOperation = 'duplicates' | 'obsolete' | 'topics'
export type BrowserTabObsoleteReason = 'empty-redirect' | 'expired-interstitial'

export type BrowserTabOrganizationCandidate = {
  page: BrowserTabTreePage
  committedUrl: string
  documentRevision: string
  text: string | null
  textComplete: boolean
  navigationFingerprint?: string
  /** Null until the page loads. */
  partitionId: string | null
  canClose: boolean
  /** Allowed once someone chooses this page. `canClose` needs proof that nothing would be lost. */
  canCloseDuplicate: boolean
  caution?: DuplicateCaution
  canGroup: boolean
  obsoleteReason: BrowserTabObsoleteReason | null
}

export type BrowserTabOrganizationClose = {
  candidate: BrowserTabOrganizationCandidate
  reason: 'same-url' | 'same-content' | BrowserTabObsoleteReason
  keep?: BrowserTabOrganizationCandidate
  textDiffers?: boolean
}

export type BrowserTabOrganizationGroup = {
  title: string
  members: BrowserTabOrganizationCandidate[]
}

export type BrowserTabOrganizationPlan = {
  closes: BrowserTabOrganizationClose[]
  groups: BrowserTabOrganizationGroup[]
  /** Pages that share a URL and profile with another page. */
  sameUrl: ReadonlySet<BrowserTabOrganizationCandidate>
}

type ComparablePage = {
  candidate: BrowserTabOrganizationCandidate
  url: URL | undefined
  profile: string
  substantialText: boolean
}

const MIN_READABLE_WORDS = 24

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
  const { page } = candidate
  return {
    candidate,
    url,
    profile: JSON.stringify([
      page.executionHostId ?? null,
      page.browserRuntimeEnvironmentId ?? null,
      page.sessionProfileId ?? null,
      page.sessionPartition ?? null
    ]),
    substantialText:
      (candidate.text?.normalize('NFKC').match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >=
      MIN_READABLE_WORDS
  }
}

export function browserTabDuplicateReason(
  a: BrowserTabOrganizationCandidate,
  b: BrowserTabOrganizationCandidate
): 'same-url' | 'same-content' | null {
  return duplicateReason(comparable(a), comparable(b))
}

function duplicateReason(a: ComparablePage, b: ComparablePage): 'same-url' | 'same-content' | null {
  const partitions = [a.candidate.partitionId, b.candidate.partitionId]
  if (
    !a.url ||
    !b.url ||
    a.profile !== b.profile ||
    (partitions[0] !== partitions[1] && !partitions.includes(null)) ||
    a.url.origin !== b.url.origin
  ) {
    return null
  }
  if (a.url.href === b.url.href) {
    return 'same-url'
  }
  // A matching excerpt cannot identify a complete document.
  const text = a.candidate.text
  const comparableText =
    (a.candidate.textComplete && b.candidate.textComplete) ||
    (a.candidate.navigationFingerprint &&
      a.candidate.navigationFingerprint === b.candidate.navigationFingerprint)
  if (!comparableText || !text?.trim() || text !== b.candidate.text) {
    return null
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
  return a.substantialText ? 'same-content' : null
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
        candidate.partitionId,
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

/** Of two matching pages, keep the one that is more likely to hold something unsaved. */
function keepPriority({
  canClose,
  canCloseDuplicate,
  caution
}: BrowserTabOrganizationCandidate): number {
  if (!canCloseDuplicate) {
    return 4
  }
  return caution === 'unloaded' ? 0 : caution ? 3 : canClose ? 1 : 2
}

export function planBrowserTabOrganization(
  candidates: readonly BrowserTabOrganizationCandidate[],
  operations: ReadonlySet<BrowserTabOrganizationOperation>
): BrowserTabOrganizationPlan {
  const closes: BrowserTabOrganizationClose[] = []
  const retained: ComparablePage[] = []
  const sameUrl = new Set<BrowserTabOrganizationCandidate>()
  const pages = candidates
    .map(comparable)
    .sort(
      (a, b) =>
        keepPriority(b.candidate) - keepPriority(a.candidate) ||
        Number(b.candidate.page.active) - Number(a.candidate.page.active)
    )
  for (const page of pages) {
    const { candidate } = page
    if (candidate.canClose && candidate.obsoleteReason && operations.has('obsolete')) {
      closes.push({ candidate, reason: candidate.obsoleteReason })
      continue
    }
    let duplicate: BrowserTabOrganizationClose | undefined
    if (!candidate.obsoleteReason && operations.has('duplicates')) {
      for (const keep of retained) {
        if (keep.candidate.obsoleteReason) {
          continue
        }
        const reason = duplicateReason(keep, page)
        if (reason === 'same-url') {
          sameUrl.add(keep.candidate).add(candidate)
        }
        if (reason && (reason === 'same-url' ? candidate.canCloseDuplicate : candidate.canClose)) {
          const { text } = candidate
          duplicate = {
            candidate,
            keep: keep.candidate,
            reason,
            textDiffers: !!text && !!keep.candidate.text && text !== keep.candidate.text
          }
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
  const groups = operations.has('topics') ? planTopicGroups(retained) : []
  // Someone can leave a duplicate open, so it joins the group of the page it matches.
  for (const { candidate, keep } of closes) {
    if (
      keep &&
      candidate.canGroup &&
      candidate.page.worktreeId === keep.page.worktreeId &&
      candidate.page.worktreeInstanceId === keep.page.worktreeInstanceId
    ) {
      groups.find(({ members }) => members.includes(keep))?.members.push(candidate)
    }
  }
  return { closes, groups, sameUrl }
}

/** Keeps the proposed closes someone chose, and drops those pages from the topic groups. */
export function selectBrowserTabOrganization<T extends BrowserTabOrganizationPlan>(
  plan: T,
  chosen: ReadonlySet<BrowserTabOrganizationClose>
): T {
  const closes = plan.closes.filter((close) => chosen.has(close))
  const closing = new Set(closes.map(({ candidate }) => candidate))
  const groups = plan.groups.map((group) => ({
    ...group,
    members: group.members.filter((member) => !closing.has(member))
  }))
  return { ...plan, closes, groups }
}
