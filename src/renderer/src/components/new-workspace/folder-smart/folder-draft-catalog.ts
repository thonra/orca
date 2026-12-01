import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { FolderWorkspaceSuggestion } from '../../../../../shared/folder-workspaces/folder-workspace-smart-draft'

export type FolderDraftRepository = {
  repoId: string
  executionHostId: ExecutionHostId
  displayName: string
}

export type ListedFolderDraftRepository = FolderDraftRepository & { label: string }

export type FolderDraftChild = {
  repoId: string
  executionHostId: ExecutionHostId
  displayName?: string
}

export type FolderDraftLookupProblem = {
  repository: string
  reason: 'ambiguous' | 'unavailable'
}

function labelKey(label: string): string {
  return label.trim().normalize('NFC').toLowerCase()
}

/** Use names in the brief and keep host-qualified identities in Orca. */
export function folderDraftCatalog(
  repositories: readonly FolderDraftRepository[]
): ListedFolderDraftRepository[] {
  const counts = new Map<string, number>()
  for (const { displayName } of repositories) {
    const name = labelKey(displayName)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const used = new Set<string>()
  const nextSuffix = new Map<string, number>()
  const takenNames = new Set(counts.keys())
  return repositories.map((repo) => {
    const name = labelKey(repo.displayName)
    let label = repo.displayName
    if ((counts.get(name) ?? 0) > 1) {
      let number = nextSuffix.get(name) ?? 1
      do {
        label = `${repo.displayName} (${number++})`
      } while (used.has(labelKey(label)) || takenNames.has(labelKey(label)))
      nextSuffix.set(name, number)
    }
    used.add(labelKey(label))
    return { ...repo, label }
  })
}

/** Resolve against the list shown to the agent, then check that identity against today's list. */
export function resolveFolderDraftChildren(
  suggestions: FolderWorkspaceSuggestion['children'],
  shown: readonly ListedFolderDraftRepository[],
  eligible: readonly Pick<FolderDraftRepository, 'repoId' | 'executionHostId'>[]
): { children: FolderDraftChild[]; problems: FolderDraftLookupProblem[] } {
  const children: FolderDraftChild[] = []
  const problems: FolderDraftLookupProblem[] = []
  const seen = new Set<string>()
  const refused = new Set<string>()
  for (const { repository, displayName } of suggestions) {
    const name = labelKey(repository)
    const match = shown.find((candidate) => labelKey(candidate.label) === name)
    const current =
      match &&
      eligible.find(
        (repo) => repo.repoId === match.repoId && repo.executionHostId === match.executionHostId
      )
    if (!match || !current) {
      if (!refused.has(name)) {
        refused.add(name)
        const ambiguous =
          !match && shown.some((candidate) => labelKey(candidate.displayName) === name)
        problems.push({ repository, reason: ambiguous ? 'ambiguous' : 'unavailable' })
      }
      continue
    }
    const { repoId, executionHostId } = current
    const key = JSON.stringify([
      repoId,
      executionHostId,
      labelKey(displayName ?? match.displayName)
    ])
    if (!seen.has(key)) {
      seen.add(key)
      children.push({ repoId, executionHostId, displayName })
    }
  }
  return { children, problems }
}
