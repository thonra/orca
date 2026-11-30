import { useMemo } from 'react'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { getFolderSourceRepos } from '../../../../../shared/folder-workspaces/folder-workspace-source-repos'
import { pickerRepos } from '../../../../../shared/project/catalog/hidden-projects'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ComposerRuntimeTargetSelectionInput } from '../composer-target-input-contracts'

export function useFolderTaskSourceSelection(
  {
    eligibleRepos,
    initialProjectGroupId,
    projectGroups,
    repoId: requestedRepoId,
    repos,
    selectedProjectGroup
  }: Pick<
    ComposerRuntimeTargetSelectionInput,
    | 'eligibleRepos'
    | 'initialProjectGroupId'
    | 'projectGroups'
    | 'repoId'
    | 'repos'
    | 'selectedProjectGroup'
  >,
  includeHiddenProject: (repo: Repo) => boolean
) {
  const groupSourceRepos = useMemo(
    () => getFolderSourceRepos(repos, projectGroups, selectedProjectGroup),
    [projectGroups, repos, selectedProjectGroup]
  )
  const folderTaskSourcePickerRepos = useMemo(() => {
    if (!initialProjectGroupId || !selectedProjectGroup) {
      return pickerRepos(groupSourceRepos, requestedRepoId, includeHiddenProject)
    }
    const hostId = getRepoExecutionHostId(selectedProjectGroup)
    const onHost = eligibleRepos.filter(
      (repo) => isGitRepoKind(repo) && getRepoExecutionHostId(repo) === hostId
    )
    return pickerRepos(onHost, requestedRepoId, includeHiddenProject)
  }, [
    eligibleRepos,
    groupSourceRepos,
    includeHiddenProject,
    initialProjectGroupId,
    requestedRepoId,
    selectedProjectGroup
  ])
  const selectedFolderSourceRepo = folderTaskSourcePickerRepos.find(
    (repo) => repo.id === requestedRepoId
  )
  const folderSourceRepos = useMemo(() => {
    // Keep automatic lookups scoped to the group and any extra project the user chose.
    return selectedFolderSourceRepo && !groupSourceRepos.includes(selectedFolderSourceRepo)
      ? [...groupSourceRepos, selectedFolderSourceRepo]
      : groupSourceRepos
  }, [groupSourceRepos, selectedFolderSourceRepo])
  const defaultFolderSourceRepoId =
    pickerRepos(groupSourceRepos).find((repo) => folderTaskSourcePickerRepos.includes(repo))?.id ??
    ''

  return {
    defaultFolderSourceRepoId,
    folderSourceRepos,
    folderTaskSourcePickerRepos,
    selectedFolderSourceRepo
  }
}
