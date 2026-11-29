// The desktop sidebar's Project sections; the paired phone calls these same functions.
import { SCOPED_PROJECT_SECTION_PREFIX } from './group-keys'
import type { ProjectOrderBy } from '../../ui-chrome/ui-chrome-types'
import { getProjectGroupIds } from '../../project/groups/project-group-membership'
import { orderProjectSections, type ActivityItem } from './project-section-order'
import {
  buildProjectGroupingIndex,
  getProjectGroupingForRepo,
  getProjectHeaderRevealTarget,
  isCheckoutScopedProjectSetup,
  type ProjectGroupingIndex,
  type ProjectGroupingModel,
  type ProjectHeaderRevealTarget,
  type ProjectSectionEntry,
  type ProjectSectionModel,
  type ProjectSectionProject,
  type ProjectSectionRepo,
  type ProjectSectionSetup
} from './project-grouping-index'

export {
  buildProjectGroupingIndex,
  getProjectGroupingForRepo,
  getProjectHeaderRevealTarget,
  isCheckoutScopedProjectSetup,
  type ProjectGroupingIndex,
  type ProjectGroupingModel,
  type ProjectHeaderRevealTarget,
  type ProjectSectionEntry,
  type ProjectSectionModel,
  type ProjectSectionProject,
  type ProjectSectionRepo,
  type ProjectSectionSetup
}

/** Actual membership, independent of where a lineage occurrence is displayed. */
export function buildProjectOwnershipIndex<Item, R extends ProjectSectionRepo>(args: {
  items: readonly Item[]
  repoIdOf: (item: Item) => string
  repoMap: ReadonlyMap<string, R>
  projectIndex: ProjectGroupingIndex | null
  projectGroupIdOf?: (item: Item) => string | null
}): Map<string, { items: Item[]; repoIds: Set<string> }> {
  const ownership = new Map<string, { items: Item[]; repoIds: Set<string> }>()
  for (const item of args.items) {
    const repoId = args.repoIdOf(item)
    const key = getProjectSectionPlacement(
      repoId,
      args.repoMap,
      args.projectIndex,
      args.projectGroupIdOf?.(item)
    ).key
    let entry = ownership.get(key)
    if (!entry) {
      entry = { items: [], repoIds: new Set<string>() }
      ownership.set(key, entry)
    }
    entry.items.push(item)
    entry.repoIds.add(repoId)
  }
  return ownership
}

export function getProjectSectionPlacement<R extends ProjectSectionRepo>(
  repoId: string,
  repoMap: ReadonlyMap<string, R>,
  projectIndex: ProjectGroupingIndex | null,
  groupId?: string | null
) {
  const grouping = getProjectGroupingForRepo(repoId, repoMap, projectIndex)
  const primaryGroupId = grouping.repo?.projectGroupId ?? null
  if (groupId === undefined || groupId === primaryGroupId) {
    return { ...grouping, projectGroupId: primaryGroupId }
  }
  return {
    ...grouping,
    repo: repoMap.get(repoId) ?? grouping.repo,
    key: `${SCOPED_PROJECT_SECTION_PREFIX}${JSON.stringify([grouping.key, groupId])}`,
    projectGroupId: groupId
  }
}

function addItemToProjectSection<Item, R extends ProjectSectionRepo>(
  sections: Map<string, ProjectSectionEntry<Item, R>>,
  item: Item,
  repoId: string,
  repoMap: ReadonlyMap<string, R>,
  projectIndex: ProjectGroupingIndex | null,
  groupId?: string | null
): void {
  const grouping = getProjectSectionPlacement(repoId, repoMap, projectIndex, groupId)
  let section = sections.get(grouping.key)
  if (!section) {
    section = {
      label: grouping.label,
      items: [],
      repo: grouping.repo,
      projectGroupId: grouping.projectGroupId,
      repoIds: new Set()
    }
    sections.set(grouping.key, section)
  }
  section.items.push(item)
  section.repoIds.add(repoId)
}

/** Open empty repo sections; requireRepo skips missing catalog IDs instead of showing Unknown. */
function ensureProjectSectionForRepo<Item, R extends ProjectSectionRepo>(
  sections: Map<string, ProjectSectionEntry<Item, R>>,
  repoId: string,
  repoMap: ReadonlyMap<string, R>,
  projectIndex: ProjectGroupingIndex | null,
  options: { requireRepo?: boolean; fallbackRepo?: R; groupId?: string | null } = {}
): void {
  const grouping = getProjectSectionPlacement(repoId, repoMap, projectIndex, options.groupId)
  if (options.requireRepo && !grouping.repo) {
    return
  }
  const section = sections.get(grouping.key)
  if (section) {
    section.repoIds.add(repoId)
    return
  }
  sections.set(grouping.key, {
    label: grouping.label,
    items: [],
    repo: grouping.repo ?? options.fallbackRepo,
    projectGroupId: grouping.repo ? grouping.projectGroupId : options.fallbackRepo?.projectGroupId,
    repoIds: new Set([repoId])
  })
}

/** Build unlabelled sections: rows, placeholders, notice repos (with catalog fallback), then pending workspace repos.
 * Header order is applied here; withRepoSectionDisplayLabels supplies labels. */
export function buildProjectSections<
  Item extends ActivityItem,
  R extends ProjectSectionRepo
>(args: {
  items: readonly Item[]
  repoIdOf: (item: Item) => string
  displayRepoIdOf?: (item: Item) => string
  projectGroupIdOf?: (item: Item) => string | null
  displayProjectGroupIdOf?: (item: Item) => string | null
  repoMap: ReadonlyMap<string, R>
  projectIndex: ProjectGroupingIndex | null
  placeholderRepoIds: Iterable<string>
  noticeRepos?: Iterable<readonly [string, R | undefined]>
  pendingRepoIds?: Iterable<string>
  pendingProjects?: Iterable<{ repoId: string; projectGroupId: string | null }>
  repoOrder: ReadonlyMap<string, number> | undefined
  projectOrderBy: ProjectOrderBy
}): [string, ProjectSectionEntry<Item, R>][] {
  const { repoMap, projectIndex } = args
  const sections = new Map<string, ProjectSectionEntry<Item, R>>()
  let anyRehomed = false
  for (let i = 0; i < args.items.length; i += 1) {
    const item = args.items[i]
    const repoId = args.repoIdOf(item)
    const displayRepoId = args.displayRepoIdOf ? args.displayRepoIdOf(item) : repoId
    const owningGroupId = args.projectGroupIdOf?.(item)
    const displayGroupId = args.displayProjectGroupIdOf
      ? args.displayProjectGroupIdOf(item)
      : owningGroupId
    if (displayRepoId !== repoId || displayGroupId !== owningGroupId) {
      anyRehomed = true
    }
    addItemToProjectSection(sections, item, displayRepoId, repoMap, projectIndex, displayGroupId)
  }
  // Repos may precede scans; ignore stale placeholder IDs instead of rendering Unknown headers.
  for (const repoId of args.placeholderRepoIds) {
    const repo = repoMap.get(repoId)
    if (!args.projectGroupIdOf || !repo?.projectGroupMemberships?.length) {
      ensureProjectSectionForRepo(sections, repoId, repoMap, projectIndex, { requireRepo: true })
      continue
    }
    for (const groupId of getProjectGroupIds(repo)) {
      ensureProjectSectionForRepo(sections, repoId, repoMap, projectIndex, { groupId })
    }
  }
  // Pinned worktrees leave natural groups, but actionable notices still need project sections.
  if (args.noticeRepos) {
    for (const [repoId, fallbackRepo] of args.noticeRepos) {
      ensureProjectSectionForRepo(sections, repoId, repoMap, projectIndex, { fallbackRepo })
    }
  }
  // Ensure a section for first-workspace creation so its pending row is not dropped.
  if (args.pendingRepoIds) {
    for (const repoId of args.pendingRepoIds) {
      ensureProjectSectionForRepo(sections, repoId, repoMap, projectIndex)
    }
  }
  for (const { repoId, projectGroupId } of args.pendingProjects ?? []) {
    ensureProjectSectionForRepo(sections, repoId, repoMap, projectIndex, {
      groupId: projectGroupId
    })
  }
  if (anyRehomed) {
    const ownership = buildProjectOwnershipIndex(args)
    for (const [key, section] of sections) {
      section.activityItems = ownership.get(key)?.items ?? []
    }
  } else {
    for (const section of sections.values()) {
      section.activityItems = section.items
    }
  }
  return orderProjectSections(sections, repoMap, args.repoOrder, args.projectOrderBy)
}
