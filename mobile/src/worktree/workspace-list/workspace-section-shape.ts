import type { Section, SectionRepo, Worktree } from './workspace-list-types'
import type { ProjectSectionModel } from '../../../../src/shared/sidebar-list/sections/project-section-grouping'
import type { ProjectOrderBy } from '../../../../src/shared/ui-chrome/ui-chrome-types'
import type { ProjectGroup } from '../../../../src/shared/project/groups/project-group-types'

export type ProjectSectionCatalog = {
  /** Catalog repos of the hosts the list shows; each without rows gets an empty section. */
  repos: readonly SectionRepo[]
  /** Null until the desktop's catalog answers; rows then group by repo, as the desktop's would. */
  grouping: ProjectSectionModel | null
  /** The desktop's project groups on the shown hosts; projects nest under them as in its sidebar. */
  projectGroups: readonly ProjectGroup[]
  /** Manual header rank; undefined keeps first-row order. */
  repoOrder: ReadonlyMap<string, number> | undefined
  projectOrderBy: ProjectOrderBy
  /** Servers whose rows list under the phone's own pairing; a project only they carry opens no empty section. */
  unlistedHostIds?: readonly string[]
}
export const NO_PROJECT_SECTION_CATALOG: ProjectSectionCatalog = {
  repos: [],
  grouping: null,
  projectGroups: [],
  repoOrder: undefined,
  projectOrderBy: 'manual'
}
// A section before lineage expansion: host rows only, no per-row view yet.
export type PlannedSection = Omit<Section, 'data'> & { data: Worktree[] }
export function makeSection(
  key: string,
  title: string,
  data: readonly Worktree[],
  decoration: { icon?: 'pin'; repo?: SectionRepo } = {}
): PlannedSection {
  return {
    key,
    title,
    ...(decoration.icon ? { icon: decoration.icon } : {}),
    ...(decoration.repo ? { repo: decoration.repo } : {}),
    data: [...data]
  }
}
