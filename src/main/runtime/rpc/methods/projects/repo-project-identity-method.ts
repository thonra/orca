import { defineMethod, notShared } from '../../core'
import { getProjectIdentityKey } from '../../../../../shared/project/host-setup/project-host-setup-projection'
import { RepoSetProjectIdentity } from '../../../../../shared/rpc-contract/projects/repo-params'
import { hostQualifiedRepoSelector } from '../../../workspaces/catalog/runtime-repo-selector'
import { projectRepoVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'

export const REPO_PROJECT_IDENTITY_METHOD = defineMethod({
  name: 'repo.setProjectIdentity',
  ...notShared('workspace'),
  params: RepoSetProjectIdentity,
  handler: async (params, context) => {
    const repo = await context.runtime.setRepoProjectIdentity(
      hostQualifiedRepoSelector(params.repo, params.repoHostId),
      params.projectId
    )
    return {
      repo: projectRepoVisibilityForClient(repo, context),
      projectId: getProjectIdentityKey(repo)
    }
  }
})
