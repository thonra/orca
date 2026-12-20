import type { StoreRuntimeState } from '../store-runtime-state'
import type { RepoLifecycleOperations } from './repo-lifecycle-operations'
import type { WriteSchedulingOperations } from '../profile-writing/write-scheduling'
import type { MetadataLineageOperations } from '../workspace-lineage/metadata-lineage-operations'

export type ProjectCollectionOperationsRuntime = Pick<
  StoreRuntimeState,
  | 'folderWorkspaceOperations'
  | 'gitUsernameCache'
  | 'projectGroupOperations'
  | 'projectHostOperations'
  | 'state'
  | 'stateWriteListeners'
  | 'orcadTerminalRestoreHints'
>
export type ProjectCollectionOperationsContext = {
  runtime: ProjectCollectionOperationsRuntime
  repos: RepoLifecycleOperations
  scheduling: WriteSchedulingOperations
  metadata: MetadataLineageOperations
}
