import { randomUUID } from 'node:crypto'
import type { ProjectGroupMembershipMutation } from '../../../shared/project/groups/project-group-types'
import { getNextProjectGroupOrder } from '../../../shared/project/groups/project-groups'
import {
  hasProjectGroup,
  removeProjectGroupMemberships
} from '../../../shared/project/groups/project-group-membership'
import type { Repo } from '../../../shared/repository/repo-types'

export function applyProjectGroupMembership(
  repo: Repo,
  siblings: readonly Repo[],
  mutation: ProjectGroupMembershipMutation
): Repo | null {
  const { groupId } = mutation
  const primary = repo.projectGroupId ?? null
  const current = repo.projectGroupMemberships ?? []
  if (mutation.kind === 'remove') {
    return removeProjectGroupMemberships(repo, new Set([mutation.groupId]))
  }
  if (mutation.kind === 'reorder') {
    if (groupId === primary) {
      return { ...repo, projectGroupOrder: mutation.order }
    }
    return {
      ...repo,
      projectGroupMemberships: current.map((entry) =>
        entry.groupId === groupId ? { ...entry, order: mutation.order } : entry
      )
    }
  }
  if (hasProjectGroup(repo, mutation.groupId)) {
    return mutation.kind === 'add' ? repo : null
  }
  const order = getNextProjectGroupOrder(siblings, groupId)
  if (mutation.kind === 'add') {
    if (repo.kind === 'folder') {
      return null
    }
    return {
      ...repo,
      projectGroupMemberships: [
        ...current,
        { groupId: mutation.groupId, scopeId: randomUUID(), order }
      ]
    }
  }
  if (mutation.fromGroupId === primary) {
    return { ...repo, projectGroupId: groupId, projectGroupOrder: order }
  }
  if (!mutation.fromGroupId || !hasProjectGroup(repo, mutation.fromGroupId)) {
    return null
  }
  return {
    ...repo,
    projectGroupMemberships: current.map((entry) =>
      entry.groupId === mutation.fromGroupId
        ? { ...entry, groupId: mutation.groupId, order }
        : entry
    )
  }
}
