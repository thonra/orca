import { getRepoExecutionHostId } from '../../execution-host/execution-host'
import type { Repo } from '../../repository/repo-types'
import type { Project, ProjectHostSetup } from '../project-types'
import { getProjectHostSetupForRepo } from '../host-setup/project-host-setup-lookup'

export function bookmarkProjectForRepo(
  repo: Repo,
  projects: readonly Project[],
  setups: readonly ProjectHostSetup[]
): Project | undefined {
  const hostId = getRepoExecutionHostId(repo)
  const matching = setups.filter((entry) => entry.repoId === repo.id)
  if (matching.length && !matching.some((entry) => entry.hostId === hostId)) {
    return undefined
  }
  const setup = getProjectHostSetupForRepo(setups, repo)
  return projects.find((project) => project.id === setup.projectId)
}
