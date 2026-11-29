import { useMemo } from 'react'
import { parseGitHubIssueOrPRLink } from '../../../../../shared/github/repositories/links'
import { parseGitLabIssueOrMRLink } from '../../../../../shared/new-workspace/gitlab-links'
import { isSmartWorkspaceSourceQueryWithinLimit } from '../../../../../shared/new-workspace/smart-workspace-source-query'
import {
  buildTaskSourceContextFromRepo,
  type TaskSourceContext
} from '../../../../../shared/work-items/task-source-context'
import type {
  NormalizedWorkItemSourceSearchProps,
  RepoBackedSearchTarget,
  RepoOption
} from '../name-field/smart-workspace-name-field-model'
import type { useWorkItemSourceState } from './use-work-item-source-state'

function isQualifiedRepoLink(query: string): boolean {
  return (
    isSmartWorkspaceSourceQueryWithinLimit(query) &&
    (parseGitHubIssueOrPRLink(query) !== null || parseGitLabIssueOrMRLink(query) !== null)
  )
}

export function useRepoBackedWorkItemSearch(
  props: Pick<
    NormalizedWorkItemSourceSearchProps,
    'crossRepoSwitchTarget' | 'repoBackedSearchRepos' | 'repos' | 'value'
  >,
  state: Pick<
    ReturnType<typeof useWorkItemSourceState>,
    'debouncedQuery' | 'githubItems' | 'gitlabItems'
  >,
  {
    selectedRepo,
    githubSourceContext,
    gitlabSourceContext
  }: {
    selectedRepo: RepoOption | null
    githubSourceContext: TaskSourceContext | null
    gitlabSourceContext: TaskSourceContext | null
  }
) {
  const { crossRepoSwitchTarget, repoBackedSearchRepos, repos, value } = props
  const qualifiedFolderLink =
    crossRepoSwitchTarget === 'task-source' && isQualifiedRepoLink(state.debouncedQuery)
  // Held results must respect the live input when debounce is still showing a previous URL.
  const showOnlySelectedSource =
    crossRepoSwitchTarget === 'task-source' &&
    repoBackedSearchRepos.length === 0 &&
    !isQualifiedRepoLink(value)
  const repoBackedSearchTargets = useMemo<RepoBackedSearchTarget[]>(
    () =>
      (qualifiedFolderLink
        ? repos
        : repoBackedSearchRepos.length > 0
          ? repoBackedSearchRepos
          : selectedRepo
            ? [selectedRepo]
            : []
      ).map((repo) => ({
        repo,
        githubSourceContext:
          repo.id === selectedRepo?.id && githubSourceContext?.provider === 'github'
            ? githubSourceContext
            : buildTaskSourceContextFromRepo({
                provider: 'github',
                projectId: repo.id,
                repo
              }),
        gitlabSourceContext:
          repo.id === selectedRepo?.id && gitlabSourceContext?.provider === 'gitlab'
            ? gitlabSourceContext
            : buildTaskSourceContextFromRepo({
                provider: 'gitlab',
                projectId: repo.id,
                repo
              })
      })),
    [
      githubSourceContext,
      gitlabSourceContext,
      qualifiedFolderLink,
      repoBackedSearchRepos,
      repos,
      selectedRepo
    ]
  )
  const githubItems = useMemo(
    () =>
      showOnlySelectedSource
        ? state.githubItems.filter((item) => item.repoId === selectedRepo?.id)
        : state.githubItems,
    [showOnlySelectedSource, selectedRepo?.id, state.githubItems]
  )
  const gitlabItems = useMemo(
    () =>
      showOnlySelectedSource
        ? state.gitlabItems.filter((item) => item.repoId === selectedRepo?.id)
        : state.gitlabItems,
    [showOnlySelectedSource, selectedRepo?.id, state.gitlabItems]
  )
  return { repoBackedSearchTargets, githubItems, gitlabItems }
}
