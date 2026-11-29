import { readPendingWorktreeCreationKey } from './pending-worktree-creation-keys'
import type { WorkspaceCreation } from '../../../../../../shared/sidebar-list/feed-facts/workspace-creations'
import type { SidebarFeedDomains } from '../../../../../../shared/sidebar-list/feed/sidebar-feed-domains'

/** Combine main’s shared creations with window-only preflight/server work and exclude locally completed requests. */
export function withWindowCreations(
  domains: SidebarFeedDomains,
  pendingCreationKeys: readonly string[],
  endedCreationIds: ReadonlySet<string>,
  hiddenCreationKeys: readonly string[] = []
): SidebarFeedDomains {
  let creations: Map<string, WorkspaceCreation> | null = null
  for (const creationId of endedCreationIds) {
    if (domains.creations.has(creationId)) {
      creations ??= new Map(domains.creations)
      creations.delete(creationId)
    }
  }
  for (const key of hiddenCreationKeys) {
    const creationId = key.slice(0, key.indexOf(' '))
    if (domains.creations.has(creationId)) {
      creations ??= new Map(domains.creations)
      creations.delete(creationId)
    }
  }
  for (const key of pendingCreationKeys) {
    const { creationId, repoId, projectGroupScopeId } = readPendingWorktreeCreationKey(key)
    const current = domains.creations.get(creationId)
    if (
      !current ||
      (projectGroupScopeId !== undefined && current.projectGroupScopeId !== projectGroupScopeId)
    ) {
      creations ??= new Map(domains.creations)
      creations.set(creationId, { ...current, repoId, projectGroupScopeId })
    }
  }
  return creations ? { ...domains, creations } : domains
}
