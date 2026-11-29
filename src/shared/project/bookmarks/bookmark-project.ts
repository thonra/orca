import { getRepoExecutionHostId } from '../../execution-host/execution-host'
import type { Repo } from '../../repository/repo-types'
import type { Project, ProjectHostSetup } from '../project-types'

export function bookmarkProjectForRepo(
  repo: Repo,
  projects: readonly Project[],
  setups: readonly ProjectHostSetup[]
): Project | undefined {
  const hostId = getRepoExecutionHostId(repo)
  const matching = setups.filter((entry) => entry.repoId === repo.id && entry.hostId === hostId)
  if (matching.length !== 1) {
    return undefined
  }
  const registered = projects.filter((project) => project.id === matching[0].projectId)
  return registered.length === 1 ? registered[0] : undefined
}
