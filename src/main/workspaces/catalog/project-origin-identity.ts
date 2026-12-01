import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { stripCredentialsFromMessage } from '../../../shared/git/remotes/git-remote-error'
import {
  normalizeGitRemoteUrl,
  type GitRemoteIdentity
} from '../../../shared/git/remotes/git-remote-identity'
import {
  getProjectIdForProviderIdentity,
  getRegisteredProjectProviderIdentity
} from '../../../shared/project/host-setup/project-host-setup-projection'
import type { Repo } from '../../../shared/repository/repo-types'
import { getProjectRuntimeReadGitOptions } from '../execution-host/project-runtime-git-options'
import type { ProjectRuntimeResolutionStore } from '../execution-host/local-project-runtime-resolution'
import { runGitProbeOnHost } from './repo-git-remote-identity'

export async function readProjectOriginIdentity(
  store: ProjectRuntimeResolutionStore,
  repo: Repo,
  projectId: string
): Promise<GitRemoteIdentity> {
  const options = getProjectRuntimeReadGitOptions(store, repo)
  const runGit = (args: string[]) =>
    runGitProbeOnHost(args, repo.path, LOCAL_EXECUTION_HOST_ID, options).catch(() => null)
  const checkout = await runGit(['rev-parse', '--is-inside-work-tree', '--show-prefix'])
  if (checkout?.stdout.trimEnd() !== 'true') {
    throw new Error('Orca could not verify the registered path as a Git checkout root.')
  }
  const result = await runGit(['remote', 'get-url', '--all', 'origin'])
  const url = result?.stdout.trim() ?? ''
  // Require one fetch URL and avoid persisting credentials or URL parameters.
  const remoteUrl = /[\r\n?#]/.test(url) ? '' : stripCredentialsFromMessage(url)
  const canonicalKey = normalizeGitRemoteUrl(remoteUrl)
  const remote = canonicalKey ? { canonicalKey, remoteName: 'origin', remoteUrl } : null
  const identity = remote && getRegisteredProjectProviderIdentity({ projectRemoteIdentity: remote })
  if (!remote || !identity || getProjectIdForProviderIdentity(identity) !== projectId) {
    throw new Error(
      'The Git checkout must have a single GitHub origin fetch URL matching the requested project.'
    )
  }
  return remote
}
