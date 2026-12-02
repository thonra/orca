import { stripCredentialsFromMessage } from '../../../../../shared/git/remotes/git-remote-error'
import { getProjectIdentityKey } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import type { Project } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'

/** Seed from the project remote after stripping embedded credentials: target-host clone persists URLs to .git/config and must not receive an unentered PAT. Match getProvisionedRootRecipeRepoUrl. */
export function resolveProjectCloneUrlPrefill(
  projects: readonly Project[],
  repos: readonly Repo[],
  selectedProjectId: string | null
): string {
  if (!selectedProjectId) {
    return ''
  }
  const project = projects.find((candidate) => candidate.id === selectedProjectId)
  const sourceRepoIds = project?.sourceRepoIds ?? []
  const registered = repos.find(
    (repo) =>
      repo.projectRemoteIdentity &&
      sourceRepoIds.includes(repo.id) &&
      getProjectIdentityKey(repo) === selectedProjectId
  )
  if (registered?.projectRemoteIdentity) {
    return stripCredentialsFromMessage(registered.projectRemoteIdentity.remoteUrl)
  }
  let reposById: Map<string, Repo> | undefined
  for (let index = 0; index < sourceRepoIds.length; index++) {
    if (index > 0 && !reposById) {
      reposById = new Map()
      for (const repo of repos) {
        const id = repo.id
        if (!reposById.has(id)) {
          reposById.set(id, repo)
        }
      }
    }
    const sourceId = sourceRepoIds[index]
    const source = reposById ? reposById.get(sourceId) : repos.find((repo) => repo.id === sourceId)
    const remoteUrl = source?.gitRemoteIdentity?.remoteUrl
    if (remoteUrl) {
      return stripCredentialsFromMessage(remoteUrl)
    }
  }
  return ''
}
