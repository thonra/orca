import type { UseComposerStateResult } from '@/hooks/useComposerState'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { hasProjectGroup } from '../../../../../shared/project/groups/project-group-membership'
import { NewFolderSmart } from './NewFolderSmart'

export function FolderSmartComposerControl({
  composer: { cardProps, folderSuggestions, folderChildren },
  onDraftDirtyChange
}: {
  composer: Pick<UseComposerStateResult, 'cardProps' | 'folderSuggestions' | 'folderChildren'>
  onDraftDirtyChange?: (dirty: boolean) => void
}) {
  if (!folderSuggestions || !folderChildren || !window.api.folderDraft) {
    return null
  }
  const { target, eligibleProjects, apply } = folderSuggestions
  const eligibleIds = new Set(
    eligibleProjects
      .filter((entry) => entry.executionHostId === target.executionHostId)
      .map((entry) => entry.repoId)
  )
  const repositories = folderChildren.projects.flatMap((repo) => {
    const executionHostId = getRepoExecutionHostId(repo)
    return executionHostId === target.executionHostId &&
      eligibleIds.has(repo.id) &&
      hasProjectGroup(repo, target.projectGroupId)
      ? [{ repoId: repo.id, executionHostId, displayName: repo.displayName }]
      : []
  })
  return (
    <NewFolderSmart
      key={JSON.stringify(target)}
      onDraftDirtyChange={onDraftDirtyChange}
      review={{
        target,
        repositories,
        children: folderChildren.rows.map(({ project, name }) => ({
          ...project,
          displayName: name
        })),
        name: cardProps.name,
        context: [cardProps.smartNameSelection?.label, cardProps.note].filter(Boolean).join('\n'),
        apply
      }}
    />
  )
}
