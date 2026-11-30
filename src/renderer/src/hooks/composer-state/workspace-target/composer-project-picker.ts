import { useMemo } from 'react'
import { buildNewWorkspaceCreateTargetOptions } from '@/lib/workspace/creation/new-workspace-project-options'
import { pickerRepos } from '../../../../../shared/project/catalog/hidden-projects'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ComposerRuntimeTargetSelectionInput } from '../composer-target-input-contracts'

export function useComposerProjectPicker(
  {
    eligibleRepos,
    hostOptions,
    projectGroups,
    projectHostSetups,
    projects
  }: Pick<
    ComposerRuntimeTargetSelectionInput,
    'eligibleRepos' | 'hostOptions' | 'projectGroups' | 'projectHostSetups' | 'projects'
  >,
  selectedRepo: Repo | undefined,
  includeHiddenProject: (repo: Repo) => boolean
) {
  const projectPickerRepos = useMemo(
    () =>
      pickerRepos(
        eligibleRepos,
        null,
        (repo) => repo === selectedRepo || includeHiddenProject(repo)
      ),
    [eligibleRepos, includeHiddenProject, selectedRepo]
  )
  const projectOptions = useMemo(
    () =>
      buildNewWorkspaceCreateTargetOptions({
        projects,
        projectHostSetups,
        eligibleRepos: projectPickerRepos,
        projectGroups,
        hosts: hostOptions
      }),
    [hostOptions, projectGroups, projectHostSetups, projectPickerRepos, projects]
  )
  return { projectOptions, projectPickerRepos }
}
