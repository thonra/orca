import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { SetupDecision } from '../../../../../shared/worktree/create-types'
import type { Worktree } from '../../../../../shared/worktree/types'

export type FolderComposerTarget = Readonly<{
  projectGroupId: string
  executionHostId: ExecutionHostId
}>

export type FolderChildProject = Readonly<{
  repoId: string
  executionHostId: ExecutionHostId
}>

export type FolderComposerSuggestionPatch = Readonly<{
  name?: string
  children?: readonly (FolderChildProject & { displayName?: string })[]
}>

export type FolderComposerSuggestions = {
  target: FolderComposerTarget
  eligibleProjects: readonly FolderChildProject[]
  apply: (target: FolderComposerTarget, patch: FolderComposerSuggestionPatch) => void
}

export type FolderChildDraft = {
  id: string
  project: FolderChildProject
  projectName: string
  projectPath: string
  name: string
  baseBranch?: string
  setupDecision?: SetupDecision
}

export type FolderChildRequest = FolderChildDraft & { requestId: string }

export type FolderChildResult =
  | { kind: 'waiting' | 'creating' }
  | { kind: 'failed'; message: string; needsSetupChoice?: boolean }
  | { kind: 'uncertain'; request: FolderChildRequest; message: string }
  | {
      kind: 'unattached'
      request: FolderChildRequest
      worktree: Worktree
      warning?: string
      message: string
    }
  | { kind: 'created'; warning?: string }

export function sameFolderComposerTarget(
  a: FolderComposerTarget | undefined,
  b: FolderComposerTarget
): boolean {
  return a?.projectGroupId === b.projectGroupId && a.executionHostId === b.executionHostId
}

export function sameFolderChildProject(a: FolderChildProject, b: FolderChildProject): boolean {
  return a.repoId === b.repoId && a.executionHostId === b.executionHostId
}

export function hasFolderChildName(
  rows: readonly FolderChildDraft[],
  project: FolderChildProject,
  name: string
): boolean {
  return rows.some(
    (row) => sameFolderChildProject(project, row.project) && row.name.trim() === name
  )
}

export function isValidFolderChildDraft(rows: readonly FolderChildDraft[]): boolean {
  return rows.every(
    (row) =>
      row.name.trim() &&
      !hasFolderChildName(
        rows.filter((other) => other.id !== row.id),
        row.project,
        row.name.trim()
      )
  )
}

export function createFolderChildDraft(repo: Repo, name: string): FolderChildDraft {
  return {
    id: createNonSecureContextUuid(),
    project: { repoId: repo.id, executionHostId: getRepoExecutionHostId(repo) },
    projectName: repo.displayName,
    projectPath: repo.path,
    name
  }
}

export function folderChildProjects(
  repos: readonly Repo[],
  executionHostId: ExecutionHostId,
  includeHiddenProject: (repo: Repo) => boolean
): readonly Repo[] {
  const candidates = repos.filter((repo) => getRepoExecutionHostId(repo) === executionHostId)
  const counts = new Map<string, number>()
  for (const candidate of candidates) {
    counts.set(candidate.id, (counts.get(candidate.id) ?? 0) + 1)
  }
  return candidates.filter(
    (repo) =>
      counts.get(repo.id) === 1 &&
      isGitRepoKind(repo) &&
      (!isRepoHidden(repo) || includeHiddenProject(repo))
  )
}
