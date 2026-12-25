import type { Repo } from '../../repository/repo-types'
import { carryProjectStateThroughIdentityChange } from '../catalog/project-identity-succession'
import { getProjectIdentityKey } from '../host-setup/project-host-setup-projection'
import type { Project } from '../project-types'
import type {
  BookmarkInformation,
  BookmarkLibrary,
  BookmarkProjectIdentity,
  BookmarkScope
} from './bookmark-contract'

/** Bookmark scopes accept no longer IDs, so such a project has nothing to follow. */
const MAX_SCOPE_ID_LENGTH = 256

/** Each project with its checkouts and the IDs they gave it before a remote was known. */
export function bookmarkProjectIdentities(
  projects: readonly Pick<Project, 'id' | 'sourceRepoIds'>[],
  repos: readonly Repo[]
): BookmarkProjectIdentity[] {
  return projects
    .filter((project) => project.id.length <= MAX_SCOPE_ID_LENGTH)
    .map(({ id, sourceRepoIds }) => {
      const earlierIds = repos.flatMap((repo) =>
        sourceRepoIds.includes(repo.id)
          ? [
              getProjectIdentityKey({ id: repo.id }),
              getProjectIdentityKey({ id: repo.id, gitRemoteIdentity: repo.gitRemoteIdentity })
            ]
          : []
      )
      return {
        id,
        repoIds: [...sourceRepoIds],
        earlierIds: [...new Set(earlierIds)].filter((earlier) => earlier !== id)
      }
    })
}

function projectRow(id: string, sourceRepoIds: string[]): Project {
  return { id, sourceRepoIds, displayName: '', badgeColor: '', createdAt: 0, updatedAt: 0 }
}

/** The current project that took over this information's project, by the same rule project settings follow. */
function successorOf(
  info: BookmarkInformation,
  projects: readonly BookmarkProjectIdentity[]
): string | undefined {
  const { id, kind } = info.scope
  if (kind !== 'project' || projects.some((project) => project.id === id)) {
    return undefined
  }
  const checkouts = projects
    .filter((project) => project.earlierIds.includes(id))
    .flatMap((project) => project.repoIds)
  return carryProjectStateThroughIdentityChange(
    projects.map((project) => projectRow(project.id, project.repoIds)),
    [projectRow(id, [...(info.repoIds ?? []), ...checkouts])]
  ).remappedProjectIds.get(id)
}

/** Moves information left under a project's earlier ID to its current one. Returns the same array when nothing changes. */
export function followBookmarkProjects(
  information: BookmarkInformation[],
  projects: readonly BookmarkProjectIdentity[]
): BookmarkInformation[] {
  let next = information
  for (const info of information) {
    const successor = successorOf(info, projects)
    if (!successor) {
      continue
    }
    const scope: BookmarkScope = { kind: 'project', id: successor }
    const target = next.find(
      (entry) => entry.scope.kind === 'project' && entry.scope.id === successor
    )
    if (!target) {
      next = next.map((entry) => (entry === info ? { ...info, scope } : entry))
      continue
    }
    const merged = mergeInformation(target, info)
    if (merged) {
      next = next.flatMap((entry) =>
        entry === target ? [merged.current] : entry === info ? merged.leftover : [entry]
      )
    }
  }
  return withCurrentCheckouts(next, projects)
}

/** Null when only a conflicting description is left, which stays under the earlier ID until the user removes it. */
function mergeInformation(
  target: BookmarkInformation,
  earlier: BookmarkInformation
): { current: BookmarkInformation; leftover: BookmarkInformation[] } | null {
  const conflict =
    !!earlier.description && !!target.description && earlier.description !== target.description
  if (conflict && !earlier.links.length && !earlier.slack.length) {
    return null
  }
  const links = target.links.map((link) => {
    const review = earlier.links.find((entry) => sameLink(entry, link))?.agentReview
    return review && !link.agentReview ? { ...link, agentReview: review } : link
  })
  return {
    current: {
      ...target,
      description: target.description || earlier.description,
      links: [
        ...links,
        ...earlier.links.filter((link) => !target.links.some((entry) => sameLink(entry, link)))
      ],
      slack: [
        ...target.slack,
        ...earlier.slack.filter(
          (channel) =>
            !target.slack.some(
              (entry) =>
                entry.title === channel.title &&
                entry.channel === channel.channel &&
                entry.purpose === channel.purpose
            )
        )
      ]
    },
    leftover: conflict ? [{ ...earlier, links: [], slack: [] }] : []
  }
}

type Link = BookmarkInformation['links'][number]

function sameLink(left: Link, right: Link): boolean {
  if (left.purpose !== right.purpose) {
    return false
  }
  return left.kind === 'page'
    ? right.kind === 'page' && left.url === right.url && left.title === right.title
    : right.kind === 'reference' && left.bookmarkId === right.bookmarkId
}

/** Remembers each project's checkouts, so its information can be found again once the ID changes. */
function withCurrentCheckouts(
  information: BookmarkInformation[],
  projects: readonly BookmarkProjectIdentity[]
): BookmarkInformation[] {
  const owned = new Set(projects.flatMap((project) => project.repoIds))
  let changed = false
  const next = information.map((info) => {
    const project =
      info.scope.kind === 'project' && projects.find((entry) => entry.id === info.scope.id)
    if (!project) {
      return info
    }
    // A checkout that is not listed may be on a host that is not connected.
    const unlisted = info.repoIds?.filter((id) => !owned.has(id)) ?? []
    const repoIds = [...new Set([...project.repoIds, ...unlisted])].sort()
    if (
      info.repoIds?.length === repoIds.length &&
      repoIds.every((id, i) => id === info.repoIds?.[i])
    ) {
      return info
    }
    changed = true
    return { ...info, repoIds }
  })
  return changed ? next : information
}

/** Descriptions that could not be merged because the project already has a different one. */
export function earlierBookmarkDescriptions(
  library: BookmarkLibrary,
  projects: readonly BookmarkProjectIdentity[],
  scope: BookmarkScope
): Pick<BookmarkInformation, 'scope' | 'description'>[] {
  if (scope.kind !== 'project') {
    return []
  }
  return library.information
    .filter((info) => info.description && successorOf(info, projects) === scope.id)
    .map((info) => ({ scope: info.scope, description: info.description }))
}
