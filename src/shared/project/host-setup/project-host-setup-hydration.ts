import type { Project, ProjectHostSetup } from '../project-types'
import type { Repo } from '../../repository/repo-types'
import {
  getRepoHostIdentity,
  getRepoHostIdentityForParts
} from '../../repository/repo-host-identity'
import {
  getProjectIdentityKey,
  projectHostSetupProjectionFromRepos,
  type ProjectHostSetupProjection
} from './project-host-setup-projection'

type NormalizedProjectHostSetupProjection = ProjectHostSetupProjection & {
  changed: boolean
}

function normalizeHydratedProjectHostSetupProjection(
  repos: readonly Repo[],
  projects: readonly Project[],
  setups: readonly ProjectHostSetup[],
  derived: ProjectHostSetupProjection
): NormalizedProjectHostSetupProjection {
  const repoByOwner = new Map(repos.map((repo) => [getRepoHostIdentity(repo), repo]))
  const derivedProjectIds = new Set(derived.projects.map((project) => project.id))
  const projectIdByHydratedProjectId = new Map<string, string>()
  let changed = false
  const normalizedSetups = setups.map((setup) => {
    const repo =
      repoByOwner.get(getRepoHostIdentityForParts(setup.repoId, setup.hostId)) ??
      repoByOwner.get(getRepoHostIdentityForParts(setup.id, setup.hostId))
    if (!repo) {
      return setup
    }
    const projectId = getProjectIdentityKey(repo)
    if (projectId === setup.projectId || projectId === `repo:${repo.id}`) {
      return setup
    }
    changed = true
    if (!derivedProjectIds.has(setup.projectId)) {
      projectIdByHydratedProjectId.set(setup.projectId, projectId)
    }
    return { ...setup, projectId }
  })
  const normalizedProjects = projects.flatMap((project) => {
    const projectId = projectIdByHydratedProjectId.get(project.id)
    if (!projectId || projectId === project.id) {
      return [project]
    }
    // Runtime copies may use path-scoped IDs; retain repo-derived canonical projects so VM copies share the user’s bucket.
    if (derivedProjectIds.has(projectId)) {
      changed = true
      return []
    }
    changed = true
    return [{ ...project, id: projectId }]
  })
  return { projects: normalizedProjects, setups: normalizedSetups, changed }
}

/** `overlay` rows replace `base` rows of the same key; new rows append in overlay order. */
function mergeProjectionRows<T>(
  base: readonly T[],
  overlay: readonly T[],
  getKey: (row: T) => string
): T[] {
  const merged = [...base]
  const indexByKey = new Map(merged.map((entry, index) => [getKey(entry), index]))
  for (const entry of overlay) {
    const key = getKey(entry)
    const index = indexByKey.get(key)
    if (index === undefined) {
      indexByKey.set(key, merged.length)
      merged.push(entry)
    } else {
      merged[index] = entry
    }
  }
  return merged
}

/** Whether some repo has no host setup naming it, by setup repo id or setup id. */
function hasReposWithoutProjectHostSetup(
  repos: readonly Repo[],
  setups: readonly ProjectHostSetup[]
): boolean {
  const uncovered = new Set(repos.map(getRepoHostIdentity))
  for (const setup of setups) {
    uncovered.delete(getRepoHostIdentityForParts(setup.repoId, setup.hostId))
    uncovered.delete(getRepoHostIdentityForParts(setup.id, setup.hostId))
  }
  return uncovered.size > 0
}

/** The repo-derived rows overlaid with the hydrated ones, so a repo without a setup still groups. */
function mergeDerivedProjectHostSetupProjection(
  derived: ProjectHostSetupProjection,
  normalized: ProjectHostSetupProjection
): ProjectHostSetupProjection {
  return {
    projects: mergeProjectionRows(derived.projects, normalized.projects, (project) => project.id),
    setups: mergeProjectionRows(derived.setups, normalized.setups, (setup) =>
      getRepoHostIdentityForParts(setup.id, setup.hostId)
    )
  }
}

/** Normalize hydrated IDs onto repos and fill missing setups with repo-derived rows; the renderer selector memoizes this projection. */
export function resolveProjectHostSetupProjection(
  repos: readonly Repo[],
  projects: readonly Project[],
  setups: readonly ProjectHostSetup[],
  derived: ProjectHostSetupProjection = projectHostSetupProjectionFromRepos(repos)
): ProjectHostSetupProjection {
  const normalized = normalizeHydratedProjectHostSetupProjection(repos, projects, setups, derived)
  // Older runtimes/profiles may provide partial/empty project rows beside repos; keep repo-backed fallbacks visible.
  return hasReposWithoutProjectHostSetup(repos, setups) || normalized.changed
    ? mergeDerivedProjectHostSetupProjection(derived, normalized)
    : { projects, setups }
}
