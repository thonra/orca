import {
  getWorktreeProjectGroupId,
  type ProjectGroupRepo
} from '../../project/groups/project-group-membership'
import { getVisibleLineagePlacement } from './worktree-lineage-placement'

export function filterProjectGroupLineage<Row extends { projectGroupScopeId?: string | null }>(
  rows: readonly Row[],
  childrenByParent: ReadonlyMap<string, readonly Row[]>,
  identityOf: (row: Row) => string,
  repoOf: (row: Row) => ProjectGroupRepo | undefined,
  isFolder: (row: Row) => boolean
): ReadonlyMap<string, readonly Row[]> {
  if (
    childrenByParent.size === 0 ||
    !rows.some(
      (row) => row.projectGroupScopeId !== undefined || repoOf(row)?.projectGroupMemberships?.length
    )
  ) {
    return childrenByParent
  }
  const parents = new Map(rows.map((row) => [identityOf(row), row]))
  const attached = getVisibleLineagePlacement(
    rows,
    rows.filter(isFolder),
    childrenByParent,
    identityOf
  )
  const groupOf = (row: Row) => getWorktreeProjectGroupId(repoOf(row), row.projectGroupScopeId)
  let result: Map<string, readonly Row[]> | undefined
  for (const [id, children] of childrenByParent) {
    const parent = parents.get(id)
    if (!parent || attached.has(id)) {
      continue
    }
    const group = groupOf(parent)
    const sameScope = children.filter(
      (child) =>
        isFolder(child) ||
        (parent.projectGroupScopeId === undefined &&
          child.projectGroupScopeId === undefined &&
          !repoOf(parent)?.projectGroupMemberships?.length &&
          !repoOf(child)?.projectGroupMemberships?.length) ||
        groupOf(child) === group
    )
    if (sameScope.length < children.length) {
      result ??= new Map(childrenByParent)
      result.set(id, sameScope)
    }
  }
  return result ?? childrenByParent
}
