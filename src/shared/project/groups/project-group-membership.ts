import type { ProjectGroupMembership, Repo } from '../../repository/repo-types'

export type ProjectGroupRepo = Pick<
  Repo,
  'projectGroupId' | 'projectGroupOrder' | 'projectGroupMemberships'
>

export function getProjectGroupIds(repo: ProjectGroupRepo): string[] {
  const additionalIds = repo.projectGroupMemberships?.map(({ groupId }) => groupId) ?? []
  return repo.projectGroupId ? [repo.projectGroupId, ...additionalIds] : additionalIds
}

export function hasProjectGroup(repo: ProjectGroupRepo, groupId: string): boolean {
  return (
    repo.projectGroupId === groupId ||
    (repo.projectGroupMemberships?.some((membership) => membership.groupId === groupId) ?? false)
  )
}

export function getProjectOrderInGroup(
  repo: ProjectGroupRepo,
  groupId: string | null
): number | undefined {
  if (groupId === (repo.projectGroupId ?? null)) {
    return repo.projectGroupOrder
  }
  return repo.projectGroupMemberships?.find((membership) => membership.groupId === groupId)?.order
}

export function getWorktreeProjectGroupId(
  repo: ProjectGroupRepo | undefined,
  scopeId: string | null | undefined
): string | null {
  if (scopeId === undefined) {
    return repo?.projectGroupId ?? null
  }
  return (
    repo?.projectGroupMemberships?.find((membership) => membership.scopeId === scopeId)?.groupId ??
    null
  )
}

export function getWorktreeProjectGroupScope(
  repo: ProjectGroupRepo,
  groupId: string | null
): string | null | undefined {
  if (groupId === (repo.projectGroupId ?? null)) {
    return undefined
  }
  return (
    repo.projectGroupMemberships?.find((membership) => membership.groupId === groupId)?.scopeId ??
    null
  )
}

export function removeProjectGroupMemberships(
  repo: Repo,
  deletedGroupIds: ReadonlySet<string>
): Repo {
  const primaryRemoved = repo.projectGroupId != null && deletedGroupIds.has(repo.projectGroupId)
  const current = repo.projectGroupMemberships
  const remaining = current?.filter(({ groupId }) => !deletedGroupIds.has(groupId))
  if (!primaryRemoved && remaining?.length === current?.length) {
    return repo
  }
  return {
    ...repo,
    ...(primaryRemoved ? { projectGroupId: null } : {}),
    ...(current ? { projectGroupMemberships: remaining } : {})
  }
}

export function normalizeAdditionalProjectGroups(repo: Repo, groupIds: ReadonlySet<string>): Repo {
  const current = repo.projectGroupMemberships
  if (current === undefined) {
    return repo
  }
  const seenGroups = new Set([repo.projectGroupId])
  const seenScopes = new Set<string>()
  const memberships: ProjectGroupMembership[] = []
  if (Array.isArray(current)) {
    for (const membership of current) {
      if (
        typeof membership?.groupId !== 'string' ||
        typeof membership.scopeId !== 'string' ||
        !membership.scopeId ||
        !groupIds.has(membership.groupId) ||
        seenGroups.has(membership.groupId) ||
        seenScopes.has(membership.scopeId)
      ) {
        continue
      }
      seenGroups.add(membership.groupId)
      seenScopes.add(membership.scopeId)
      memberships.push(membership)
    }
    if (memberships.length === current.length) {
      return repo
    }
  }
  return { ...repo, projectGroupMemberships: memberships }
}
