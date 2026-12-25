import { findMatchingRepoForSlug } from '@/components/new-workspace/source-search/smart-workspace-repo-slug'
import type { RepoSlugTarget } from '@/components/new-workspace/name-field/smart-workspace-name-field-model'
import {
  lookupGitHubWorkItemByOwnerRepoForSource,
  lookupGitHubWorkItemForSource
} from '@/lib/work-items/github/github-work-item-source-lookup'
import {
  lookupSmartGitHubSubmitItem,
  type SmartGitHubSubmitIntent
} from '@/lib/work-items/github/smart-github-submit'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { buildTaskSourceContextFromRepo } from '../../../../../shared/work-items/task-source-context'

export async function lookupFolderGitHubSubmitItem(
  repos: readonly Repo[],
  intent: SmartGitHubSubmitIntent,
  groupEntrySelectedRepoId?: string
): Promise<GitHubWorkItem | undefined> {
  const targets: RepoSlugTarget[] = repos.map((repo) => ({
    repo,
    sourceContext: buildTaskSourceContextFromRepo({ provider: 'github', projectId: repo.id, repo })
  }))
  const lookup = ({ repo, sourceContext }: RepoSlugTarget) =>
    lookupSmartGitHubSubmitItem({
      repoPath: repo.path,
      repoId: repo.id,
      sourceContext,
      intent,
      wakeWslDistro: true,
      workItem: lookupGitHubWorkItemForSource,
      workItemByOwnerRepo: lookupGitHubWorkItemByOwnerRepoForSource
    }).catch(() => null)

  if (groupEntrySelectedRepoId !== undefined && intent.kind === 'link') {
    const selected = targets.find(({ repo }) => repo.id === groupEntrySelectedRepoId)
    const preferred = selected
      ? [selected, ...targets.filter((target) => target !== selected)]
      : targets
    const matched = await findMatchingRepoForSlug(preferred, intent, new Map())
    const target = matched ?? selected
    return target ? ((await lookup(target)) ?? undefined) : undefined
  }
  const items = await Promise.all(targets.map(lookup))
  return items
    .filter((candidate): candidate is GitHubWorkItem => candidate !== null)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0]
}
