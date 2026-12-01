import { z } from 'zod'
import { bookmarkDescription, webBookmarkUrl } from '../bookmarks/bookmark-contract'
import { JIRA_ISSUE_KEY_PATTERN, parseJiraIssueUrl } from '../../jira/jira-issue-url'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

import {
  draftGenerationRequestSchema,
  type DraftGenerationFailure,
  type DraftGenerationMessage
} from '../../text-generation/draft-generation'

export {
  DRAFT_SOURCE_LIMIT as PROJECT_GROUP_SOURCE_LIMIT,
  DRAFT_AGENTS as PROJECT_GROUP_DRAFT_AGENTS,
  DRAFT_CONVERSATION_WINDOW as PROJECT_GROUP_CONVERSATION_WINDOW,
  type DraftAgent as ProjectGroupDraftAgent
} from '../../text-generation/draft-generation'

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

export const projectGroupDraftRequestSchema = lazyZodSchema(() =>
  draftGenerationRequestSchema.extend({
    currentDraft: z.object({ name: z.string().max(100), description: bookmarkDescription })
  })
)

export const projectGroupDraftSchema = lazyZodSchema(() =>
  z.strictObject({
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
export type ProjectGroupDraftMessage = DraftGenerationMessage

export const projectGroupRefinementSchema = lazyZodSchema(() =>
  z.strictObject({
    reply: z.string().trim().min(1).max(500),
    draft: projectGroupDraftSchema.nullable()
  })
)

export type ProjectGroupDraftResult =
  | ({ status: 'ready' } & z.infer<typeof projectGroupRefinementSchema>)
  | DraftGenerationFailure
  | { status: 'needs-context' }
