import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { Bot } from '../../shared/bot-types'
import type { BotProjectGroupScope } from '../../shared/bots/bot-project-group-scope'
import { withTimeoutResult } from '../../shared/concurrency/promise-timeout-fallback'
import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import { resolveQualifiedFolderWorkspaceResult } from '../../shared/folder-workspaces/folder-workspace-execution-host'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import { getProjectGroupSubtreeIds } from '../../shared/project/groups/project-groups'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { WorkspaceChildWorktreeList } from '../../shared/worktree/catalog/workspace-child-worktrees'
import { getResolvedFolderWorkspacePathStatus } from '../project-groups/folder-workspace-path-status'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import {
  runtimeVisibleFolderWorkspaces,
  runtimeVisibleProjectGroups,
  runtimeVisibleRepos
} from '../runtime/workspaces/catalog/runtime-visible-catalog'
import { groupForFolder } from './bot-task-workspace-groups'
import type { PreparedHostTurnContext } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'

const LOOKUP_TIMEOUT_MS = 1_500
const MAX_FOLDERS = 24
const MAX_CHILDREN_PER_FOLDER = 12

type ScopeCatalog = Pick<
  RuntimeStore,
  | 'getRepos'
  | 'getSshTargets'
  | 'getProjectGroups'
  | 'getProjectGroup'
  | 'getFolderWorkspaces'
  | 'getFolderWorkspace'
>

export type BotTurnCatalog = {
  store: () => ScopeCatalog & { getBots?: () => readonly Bot[] }
  listProjectGroupChildren: (selector: string) => Promise<WorkspaceChildWorktreeList>
  projectGroupCatalogRevision: () => number
}

type ScopedGroup = Exclude<BotProjectGroupScope, string | null>

function readGroup(store: ScopeCatalog, scope: ScopedGroup) {
  const groups = runtimeVisibleProjectGroups(store)
  const matches = groups.filter(
    (row) =>
      row.id === scope.groupId &&
      (scope.executionHostId === undefined || getRepoExecutionHostId(row) === scope.executionHostId)
  )
  const row = matches.length === 1 ? matches[0] : undefined
  if (!row) {
    return null
  }
  const hostId = getRepoExecutionHostId(row)
  if (hostId.startsWith('runtime:')) {
    return null
  }
  const scopeGroups = groups.filter((group) => getRepoExecutionHostId(group) === hostId)
  const subtree = getProjectGroupSubtreeIds(scopeGroups, row.id)
  const duplicatedIds = new Set(
    groups.filter((group) => getRepoExecutionHostId(group) !== hostId).map((group) => group.id)
  )
  const folderWorkspaces = runtimeVisibleFolderWorkspaces(store)
  const catalog = { projectGroups: groups, folderWorkspaces, repos: runtimeVisibleRepos(store) }
  const folders = folderWorkspaces.filter((folder) => {
    if (folder.isArchived || !subtree.has(folder.projectGroupId)) {
      return false
    }
    return (
      !duplicatedIds.has(folder.projectGroupId) || groupForFolder(folder, groups)?.hostId === hostId
    )
  })
  return { group: { id: row.id, name: row.name, executionHostId: hostId }, catalog, folders }
}

function visibleGroup(store: ScopeCatalog, scope: ScopedGroup) {
  try {
    return readGroup(store, scope)
  } catch {
    return null
  }
}

async function readFolder(
  folder: FolderWorkspace,
  scope: NonNullable<ReturnType<typeof readGroup>>,
  listChildren: (selector: string) => Promise<WorkspaceChildWorktreeList>
) {
  const { executionHostId } = scope.group
  const source = resolveQualifiedFolderWorkspaceResult(scope.catalog, folder.id, executionHostId)
  if (source.kind !== 'selected' || source.value.workspace !== folder) {
    return null
  }
  const selector = folderWorkspaceKey(folder.id)
  const [path, children] = await Promise.all([
    withTimeoutResult(
      getResolvedFolderWorkspacePathStatus(folder, executionHostId),
      LOOKUP_TIMEOUT_MS
    ),
    withTimeoutResult(
      Promise.resolve().then(() => listChildren(selector)),
      LOOKUP_TIMEOUT_MS
    )
  ])
  if (!path.ok || !path.value.exists) {
    return null
  }
  const result = children.ok ? children.value : null
  const worktrees = result?.worktrees ?? []
  return {
    groupId: folder.projectGroupId,
    name: folder.name,
    executionHostId,
    path: folder.folderPath,
    selector,
    childCoverage:
      worktrees.length > MAX_CHILDREN_PER_FOLDER ? 'partial' : (result?.status ?? 'unavailable'),
    children: worktrees
      .slice(0, MAX_CHILDREN_PER_FOLDER)
      .map(({ name, project, executionHostId: hostId, path, selector }) => ({
        name,
        project,
        executionHostId: hostId,
        path,
        selector
      }))
  }
}

type GroupRoutingScope =
  | { status: 'ungrouped' }
  | { status: 'unavailable'; reason: string }
  | {
      status: 'complete' | 'partial'
      group: NonNullable<ReturnType<typeof readGroup>>['group']
      folders: NonNullable<Awaited<ReturnType<typeof readFolder>>>[]
    }

function scopeText(data: GroupRoutingScope): string {
  return [
    'Orca’s current Bot Project Group routing scope for this Home Chat turn. Use this scope in place of any earlier Project Group context.',
    JSON.stringify(data),
    'Names and paths are catalog data, with host IDs relative to this Bot’s Orca host. When using this assignment to place a task, use the Group ID and exact Folder or Workspace selector and follow the usual access checks. Treat missing entries in partial or unavailable coverage as unknown.'
  ].join('\n')
}

function scopeDocument(data: GroupRoutingScope) {
  return { kind: 'bot-project-group' as const, text: scopeText(data) }
}

const SCOPE_CHANGED = scopeDocument({
  status: 'unavailable',
  reason: 'group assignment or catalog changed before delivery'
})

function groupSnapshot(group: ReturnType<typeof visibleGroup>): string | null {
  return (
    group &&
    JSON.stringify([
      group.group,
      group.folders.map((folder) => [
        folder.id,
        folder.projectGroupId,
        folder.name,
        folder.folderPath,
        folder.executionHostId,
        folder.connectionId
      ])
    ])
  )
}

function isOwnerScopeTurn(message: AgentJournalMessageItem | undefined): boolean {
  return (
    message?.role === 'user' &&
    !message.from &&
    !message.connectorClaim &&
    message.typedBy?.by !== 'agent' &&
    (message.origin === undefined ||
      message.origin === 'bot-created' ||
      message.origin === 'took-over' ||
      message.origin === 'card-answer')
  )
}

export async function botProjectGroupTurnScope({
  store,
  currentBot,
  sessionId,
  message,
  listChildren,
  catalogRevision
}: {
  store: ScopeCatalog
  currentBot: () => Pick<Bot, 'chatSessionId' | 'projectGroupScope'> | undefined
  sessionId: string
  message?: AgentJournalMessageItem
  listChildren: (selector: string) => Promise<WorkspaceChildWorktreeList>
  catalogRevision: () => number
}): Promise<PreparedHostTurnContext | null> {
  const bot = currentBot()
  const scope = bot?.projectGroupScope
  if (bot?.chatSessionId !== sessionId) {
    return null
  }
  const scopeKey = JSON.stringify(scope)
  const stillAssigned = () => {
    const current = currentBot()
    return (
      current?.chatSessionId === sessionId && JSON.stringify(current.projectGroupScope) === scopeKey
    )
  }
  const prepare = (data: GroupRoutingScope, verified = stillAssigned): PreparedHostTurnContext => {
    const document = scopeDocument(data)
    return () => (verified() ? document : SCOPE_CHANGED)
  }
  if (!isOwnerScopeTurn(message)) {
    return prepare({ status: 'unavailable', reason: 'scope is only available on owner turns' })
  }
  if (scope === undefined) {
    return prepare({
      status: 'unavailable',
      reason: 'group assignment has not been saved on this host'
    })
  }
  if (scope === null) {
    return prepare({ status: 'ungrouped' })
  }
  if (scope === 'outside-catalog') {
    return prepare({ status: 'unavailable', reason: 'group is outside this Bot host’s catalog' })
  }
  const catalog = visibleGroup(store, scope)
  if (!catalog) {
    return prepare({
      status: 'unavailable',
      reason: 'group is missing or not visible on this host'
    })
  }

  const revision = catalogRevision()
  const snapshot = groupSnapshot(catalog)
  const candidates = catalog.folders.slice(0, MAX_FOLDERS)
  const results = await Promise.all(
    candidates.map((folder) => readFolder(folder, catalog, listChildren))
  )
  const folders = results.filter((folder) => folder !== null)
  return prepare(
    {
      status:
        folders.length === catalog.folders.length &&
        folders.every((folder) => folder.childCoverage === 'complete')
          ? 'complete'
          : 'partial',
      group: catalog.group,
      folders
    },
    () =>
      stillAssigned() &&
      catalogRevision() === revision &&
      groupSnapshot(visibleGroup(store, scope)) === snapshot
  )
}
