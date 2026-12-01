import type { WorkspaceAttachmentMutation } from '../../../../shared/workspace-attachments/workspace-attachment-mutation'
import type { DiffCommentBaseMutation } from '../../../../shared/file-review/diff-comment-mutation'
import { randomUUID } from 'node:crypto'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { canonicalWorktreeIdentity } from '../../../../shared/worktree/identity'
import {
  composeWorktreeHostIdentity,
  getExecutionHostIdFromWorktreeHostIdentity,
  getWorktreeIdFromHostIdentity
} from '../../../../shared/worktree/host-qualified-identity'
import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import type { StoreRuntimeState } from '../store-runtime-state'

import {
  type WriteSchedulingOperations,
  scheduleSave,
  withUnreadStateHint,
  workspaceLinkWriteOptions
} from '../profile-writing/write-scheduling'
import { mergeWorktreeMetaForWrite } from './worktree-meta-write-normalization'
import { WORKTREE_METADATA_DOMAINS } from '../../profile-save-domains'
import { worktreeMetaHostFor } from '../../../../shared/worktree/metadata/local-only-worktree-meta-ids'
import { resolveAliasIdentityKey } from './worktree-identity-alias'

type MetadataRuntime = Pick<StoreRuntimeState, 'state'> &
  Partial<Pick<StoreRuntimeState, 'worktreeMetaWriteListeners'>>
export function pruneUnreferencedWorktreeIdentityMeta(
  state: PersistedState,
  candidates?: ReadonlySet<string>
): boolean {
  const referenced = new Set(Object.values(state.worktreeIdentityAliases ?? {}).flat())
  let changed = false
  const identityKeys = candidates ?? Object.keys(state.worktreeMetaByIdentity ?? {})
  for (const identityKey of identityKeys) {
    if (
      Object.hasOwn(state.worktreeMetaByIdentity ?? {}, identityKey) &&
      !referenced.has(identityKey)
    ) {
      delete state.worktreeMetaByIdentity?.[identityKey]
      changed = true
    }
  }
  return changed
}

function unambiguousLegacyMeta(
  state: PersistedState,
  worktreeId: string,
  hostId: ExecutionHostId
): WorktreeMeta | undefined {
  const row = state.worktreeMeta[worktreeId]
  if (!row || row.hostId) {
    return row?.hostId === hostId ? row : undefined
  }
  const repoId = getRepoIdFromWorktreeId(worktreeId)
  return state.repos.filter((repo) => repo.id === repoId).length <= 1 ? row : undefined
}

function migrateLegacyWorktreeMetadata(
  state: PersistedState,
  worktreeId: string,
  executionHostId: ExecutionHostId
): boolean {
  const meta = unambiguousLegacyMeta(state, worktreeId, executionHostId)
  if (!meta) {
    return false
  }
  state.worktreeMetaByIdentity ??= {}
  state.worktreeIdentityAliases ??= {}
  let changed = false
  const instanceId = meta.instanceId ?? randomUUID()
  if (!meta.instanceId) {
    meta.instanceId = instanceId
    changed = true
  }
  if (!meta.hostId) {
    meta.hostId = executionHostId
    changed = true
  }
  const identityKey = canonicalWorktreeIdentity({
    worktreeId,
    executionHostId,
    instanceId
  })
  if (!state.worktreeMetaByIdentity[identityKey]) {
    state.worktreeMetaByIdentity[identityKey] = {
      ...meta,
      instanceId,
      hostId: executionHostId
    }
    changed = true
  }
  const alias = composeWorktreeHostIdentity(executionHostId, worktreeId)
  const aliases = state.worktreeIdentityAliases[alias] ?? []
  if (aliases.length === 0) {
    state.worktreeIdentityAliases[alias] = [identityKey]
    changed = true
  }
  return changed
}

export function removeWorktreeMetadataForHost(
  state: PersistedState,
  worktreeId: string,
  executionHostId: ExecutionHostId | undefined
): boolean {
  let changed = false
  for (const alias of Object.keys(state.worktreeIdentityAliases ?? {})) {
    if (getWorktreeIdFromHostIdentity(alias) !== worktreeId) {
      continue
    }
    if (
      executionHostId !== undefined &&
      getExecutionHostIdFromWorktreeHostIdentity(alias) !== executionHostId
    ) {
      continue
    }
    delete state.worktreeIdentityAliases?.[alias]
    changed = true
  }
  return pruneUnreferencedWorktreeIdentityMeta(state) || changed
}

/** Migrate only this host's locator alias; local moves cannot rewrite another host's paths. */
export function migrateWorktreeMetadataLocator(
  state: PersistedState,
  oldWorktreeId: string,
  newWorktreeId: string,
  executionHostId: ExecutionHostId
): boolean {
  if (oldWorktreeId === newWorktreeId) {
    return false
  }
  const oldAlias = composeWorktreeHostIdentity(executionHostId, oldWorktreeId)
  const identityKeys = state.worktreeIdentityAliases?.[oldAlias]
  if (!identityKeys || identityKeys.length === 0) {
    return false
  }
  const newAlias = composeWorktreeHostIdentity(executionHostId, newWorktreeId)
  state.worktreeIdentityAliases ??= {}
  // Keep the source on destination collision rather than losing metadata or making both unreadable.
  if ((state.worktreeIdentityAliases[newAlias] ?? []).length > 0) {
    return false
  }
  state.worktreeIdentityAliases[newAlias] = [...identityKeys]
  delete state.worktreeIdentityAliases[oldAlias]
  return true
}
/** Read-only O(1) host-scoped metadata lookup: never migrates legacy rows or schedules a save. */
export function peekWorktreeMetaForHost(
  runtime: MetadataRuntime,
  worktreeId: string,
  requestedHostId: ExecutionHostId
): WorktreeMeta | undefined {
  const state = runtime.state
  const executionHostId = worktreeMetaHostFor(worktreeId, requestedHostId)
  const alias = composeWorktreeHostIdentity(executionHostId, worktreeId)
  const identityKey = resolveAliasIdentityKey(state, alias)
  if (identityKey) {
    return state.worktreeMetaByIdentity?.[identityKey]
  }
  const legacy = state.worktreeMeta[worktreeId]
  return !legacy?.hostId || legacy.hostId === executionHostId ? legacy : undefined
}

export type WorktreeMetadataHostQuery = [
  worktreeId: string,
  executionHostId: ExecutionHostId,
  options?: { requireUnambiguous?: true }
]

export function getWorktreeMetaForHost(
  runtime: MetadataRuntime,
  scheduling: WriteSchedulingOperations,
  ...[worktreeId, requestedHostId, options]: WorktreeMetadataHostQuery
): WorktreeMeta | undefined {
  const state = runtime.state
  const executionHostId = worktreeMetaHostFor(worktreeId, requestedHostId)
  if (options?.requireUnambiguous) {
    return getUnambiguousWorktreeMetaForHost(state, worktreeId, executionHostId)
  }
  const changed = migrateLegacyWorktreeMetadata(state, worktreeId, executionHostId)
  const alias = composeWorktreeHostIdentity(executionHostId, worktreeId)
  const identityKey = resolveAliasIdentityKey(state, alias)
  if (changed) {
    scheduleSave(scheduling, WORKTREE_METADATA_DOMAINS)
  }
  if (identityKey) {
    return state.worktreeMetaByIdentity?.[identityKey]
  }
  return unambiguousLegacyMeta(state, worktreeId, executionHostId)
}

function getUnambiguousWorktreeMetaForHost(
  state: MetadataRuntime['state'],
  worktreeId: string,
  hostId: ExecutionHostId
): WorktreeMeta | undefined {
  const alias = composeWorktreeHostIdentity(hostId, worktreeId)
  const identities = state.worktreeIdentityAliases?.[alias] ?? []
  if (identities.length) {
    const row = identities.length === 1 ? state.worktreeMetaByIdentity?.[identities[0]] : undefined
    return row?.hostId === hostId ? row : undefined
  }
  return unambiguousLegacyMeta(state, worktreeId, hostId)
}

export { getAllWorktreeMetaForHost } from './worktree-host-meta-projection'

export function setWorktreeMetaForHost(
  runtime: MetadataRuntime,
  scheduling: WriteSchedulingOperations,
  worktreeId: string,
  requestedHostId: ExecutionHostId,
  meta: Partial<WorktreeMeta> & WorkspaceAttachmentMutation & DiffCommentBaseMutation
): WorktreeMeta {
  const state = runtime.state
  const executionHostId = worktreeMetaHostFor(worktreeId, requestedHostId)
  const migrated = migrateLegacyWorktreeMetadata(state, worktreeId, executionHostId)
  const alias = composeWorktreeHostIdentity(executionHostId, worktreeId)
  const identityKeys = state.worktreeIdentityAliases?.[alias] ?? []
  if (identityKeys.length > 1 && meta.instanceId === undefined) {
    // The refused write still migrated the legacy row; save it and tell observers.
    if (migrated) {
      scheduleSave(scheduling, WORKTREE_METADATA_DOMAINS)
    }
    throw new Error('Worktree identity is ambiguous for this host and locator.')
  }
  const existingIdentityKey = resolveAliasIdentityKey(state, alias)
  const existingIdentityMeta = existingIdentityKey
    ? state.worktreeMetaByIdentity?.[existingIdentityKey]
    : undefined
  const legacy = state.worktreeMeta[worktreeId]
  const existing = existingIdentityMeta ?? unambiguousLegacyMeta(state, worktreeId, executionHostId)
  // Explicit instance IDs rotate identity; otherwise preserve the existing incarnation.
  const instanceId = meta.instanceId ?? existing?.instanceId ?? randomUUID()
  const identityKey = canonicalWorktreeIdentity({ worktreeId, executionHostId, instanceId })
  const updated = mergeWorktreeMetaForWrite(existing, meta, {
    instanceId,
    hostId: executionHostId
  })
  state.worktreeMetaByIdentity ??= {}
  state.worktreeIdentityAliases ??= {}
  if (existingIdentityKey && existingIdentityKey !== identityKey) {
    delete state.worktreeMetaByIdentity[existingIdentityKey]
  }
  state.worktreeMetaByIdentity[identityKey] = updated
  state.worktreeIdentityAliases[alias] = [identityKey]
  // Only the first known host owns the legacy locator projection.
  if (!legacy || legacy.hostId === executionHostId) {
    state.worktreeMeta[worktreeId] = updated
  }
  const singleWorkspaceUnmoved =
    !migrated &&
    identityKeys.length <= 1 &&
    (!existing?.hostId || existing.hostId === executionHostId)
  const linkWriteOptions = singleWorkspaceUnmoved
    ? workspaceLinkWriteOptions(
        {
          worktreeId,
          sshHostId: executionHostId === LOCAL_EXECUTION_HOST_ID ? null : executionHostId
        },
        'externalConversations' in meta ||
          existing?.externalConversations !== updated.externalConversations,
        updated.externalConversations
      )
    : undefined
  scheduleSave(
    scheduling,
    WORKTREE_METADATA_DOMAINS,
    undefined,
    undefined,
    // A migrated, rehomed or adopted row can change what this or another locator reads.
    singleWorkspaceUnmoved && meta.instanceId === undefined
      ? withUnreadStateHint(linkWriteOptions, existing, updated)
      : linkWriteOptions
  )
  for (const listener of runtime.worktreeMetaWriteListeners ?? []) {
    try {
      listener({ worktreeId, hostId: executionHostId, previous: existing, next: updated })
    } catch (error) {
      // The row is already written; an observer's failure must not report the write as failed.
      console.error('[worktree-meta] write listener failed:', error)
    }
  }
  return updated
}
