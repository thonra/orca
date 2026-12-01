import { z } from 'zod'
import { bookmarkDescription, webBookmarkUrl } from '../bookmarks/bookmark-contract'
import { JIRA_ISSUE_KEY_PATTERN, parseJiraIssueUrl } from '../../jira/jira-issue-url'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const PROJECT_GROUP_SOURCE_LIMIT = 12_000
export const PROJECT_GROUP_DRAFT_AGENTS = ['codex', 'claude'] as const
export type ProjectGroupDraftAgent = (typeof PROJECT_GROUP_DRAFT_AGENTS)[number]
export const PROJECT_GROUP_CONVERSATION_WINDOW = 8

const SOURCE_URL = /https?:\/\/[^\s<>"'`，。；！？、）】]+/gi
const REFERENCE_LABELS = new Set(['jira', 'issue', 'ticket', 'link', 'url', '工单', '链接'])

export function projectGroupDraftSource(source: string) {
  const links = new Map<string, { title: string; url: string }>()
  const context = source
    .replace(SOURCE_URL, (match) => {
      const candidate = match.replace(/[),.;!?\]}]+$/, '')
      const url = webBookmarkUrl(candidate)
      if (!url) {
        return ' '
      }
      const issueKey = parseJiraIssueUrl(url)?.issueKey
      const title = issueKey ?? url.slice(0, 256)
      links.set(url, { title, url })
      return `${issueKey ?? ' '}${match.slice(candidate.length)}`
    })
    .trim()
  const hasContext = context
    .split(/[\s()[\]{}<>`|,.!?;:，。！？；：、]+/)
    .some(
      (token) =>
        /[\p{L}\p{N}]/u.test(token) &&
        !REFERENCE_LABELS.has(token.toLowerCase()) &&
        !JIRA_ISSUE_KEY_PATTERN.test(token) &&
        !/^#?\d+$/.test(token)
    )
  return { context, hasContext, links: [...links.values()] }
}

const projectGroupDraftMessageSchema = lazyZodSchema(() =>
  z.object({
    role: z.enum(['user', 'assistant']),
    text: z.string().min(1).max(PROJECT_GROUP_SOURCE_LIMIT)
  })
)

export const projectGroupDraftRequestSchema = lazyZodSchema(() =>
  z.object({
    requestId: z.uuid(),
    agent: z.enum(PROJECT_GROUP_DRAFT_AGENTS),
    source: z.string().min(1).max(PROJECT_GROUP_SOURCE_LIMIT),
    history: projectGroupDraftMessageSchema.array().max(PROJECT_GROUP_CONVERSATION_WINDOW),
    currentDraft: z.object({ name: z.string().max(100), description: bookmarkDescription })
  })
)

export const projectGroupDraftSchema = lazyZodSchema(() =>
  z.object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[^\r\n]+$/),
    description: bookmarkDescription.pipe(z.string().min(1))
  })
)

export type ProjectGroupDraftRequest = z.infer<typeof projectGroupDraftRequestSchema>
export type ProjectGroupDraft = z.infer<typeof projectGroupDraftSchema>
export type ProjectGroupDraftMessage = z.infer<typeof projectGroupDraftMessageSchema>

export const projectGroupRefinementSchema = lazyZodSchema(() =>
  z.object({
    reply: z.string().trim().min(1).max(500),
    draft: projectGroupDraftSchema.nullable()
  })
)

export type ProjectGroupDraftResult =
  | ({ status: 'ready' } & z.infer<typeof projectGroupRefinementSchema>)
  | { status: 'needs-context' | 'unavailable' | 'timed-out' | 'canceled' | 'failed' }
