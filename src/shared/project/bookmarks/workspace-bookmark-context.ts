import { getWorktreeProjectGroupId } from '../groups/project-group-membership'
import { isGitRepoKind } from '../../repository/repo-kind'
import type { ProjectGroupRepo } from '../groups/project-group-membership'
import type { Project } from '../project-types'
import type { BookmarkLibrary, BookmarkScope } from './bookmark-contract'
import { informationForScope, isBookmarkReviewed, scopedBookmarkPage } from './bookmark-information'

type Source = { scope: BookmarkScope; name: string }
type ScopeInput = {
  repo: (ProjectGroupRepo & { kind?: 'git' | 'folder' }) | undefined
  project: Pick<Project, 'id' | 'displayName'> | undefined
  membershipScopeId: string | null | undefined
  parentGroupId: string | undefined
  groupName: (id: string) => string | undefined
}

export function workspaceBookmarkSources(input: ScopeInput): Source[] {
  const { repo, project, membershipScopeId, parentGroupId, groupName } = input
  const scopes = repo?.projectGroupMemberships?.filter(
    ({ scopeId }) => scopeId === membershipScopeId
  )
  const groupId =
    membershipScopeId === undefined
      ? (parentGroupId ?? getWorktreeProjectGroupId(repo, membershipScopeId))
      : scopes?.length === 1
        ? scopes[0].groupId
        : null
  const sources: Source[] = []
  const name = groupId ? groupName(groupId) : undefined
  if (groupId && name) {
    sources.push({ scope: { kind: 'group', id: groupId }, name })
  }
  if (repo && project && isGitRepoKind(repo)) {
    sources.push({ scope: { kind: 'project', id: project.id }, name: project.displayName })
  }
  return sources
}

function contextSection(library: BookmarkLibrary, { scope, name }: Source): string | null {
  const info = informationForScope(library, scope)
  if (!info) {
    return null
  }
  const label = scope.kind === 'group' ? 'Group' : 'Project'
  const lines = [
    `${label} ${JSON.stringify(name.slice(0, 180))} (Orca ID ${JSON.stringify(scope.id)})`
  ]
  if (info.description) {
    lines.push(`Description ${JSON.stringify(info.description.slice(0, 800))}`)
  }
  let skipped = false
  const append = (entry: string): void => {
    if (lines.join('\n').length + entry.length <= 2400) {
      lines.push(entry)
    } else {
      skipped = true
    }
  }
  for (const channel of info.slack) {
    append(
      `Slack channel ${JSON.stringify({
        title: channel.title,
        channel: channel.channel,
        purpose: channel.purpose
      })}`
    )
  }
  for (const link of info.links) {
    const page = scopedBookmarkPage(library, link)
    if (page && isBookmarkReviewed(link, page)) {
      append(
        `Bookmark ${JSON.stringify({
          title: page.title,
          url: page.url,
          purpose: link.purpose,
          source: link.kind === 'reference' ? 'Global Bookmarks (shared reference)' : label,
          origin: page.origin ?? 'unrecorded',
          review: 'Included by the user for this scope'
        })}`
      )
    }
  }
  if (skipped) {
    lines.push('Additional entries are available in Orca Info.')
  }
  return lines.length > 1 ? lines.join('\n') : null
}

export function workspaceBookmarkContext(
  library: BookmarkLibrary,
  sources: ReturnType<typeof workspaceBookmarkSources>
): string {
  const sections = sources.flatMap((source) => contextSection(library, source) ?? [])
  if (!sections.length) {
    return ''
  }
  return [
    'Orca workspace context v1',
    'Descriptions and Slack references are user-entered. Reviewed bookmark titles and URLs are reference data. Open links or read Slack via your existing connector only as needed for the task.',
    ...sections
  ].join('\n\n')
}

export function combineBookmarkContext(prompt: string, context: string): string {
  return [prompt.trim(), context].filter(Boolean).join('\n\n')
}
