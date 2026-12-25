import { vi } from 'vitest'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { folderWorkspaceToWorktree } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { FolderWorkspace } from '../../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { WorkspaceLineage } from '../../../../../../shared/worktree/lineage-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { BotItemsStore } from '../../../../../bots/bot-items-store'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import type { RuntimeRepoSelector } from '../../../../workspaces/catalog/runtime-repo-selector'
import type { WorkerStartInput } from './start/worker-start-input'
import type { previewBotTaskWorkspace } from './bot-task-workspace-routing'
import type { WorkerStartMutation } from './start/worker-start-mutation'

export const ISSUE = 'https://github.com/owner/delivery/issues/7'
export const folder: FolderWorkspace = {
  id: 'story',
  projectGroupId: 'engineering',
  name: 'Delivery story',
  folderPath: '/projects/docs',
  linkedTask: {
    provider: 'github',
    type: 'issue',
    number: 7,
    url: ISSUE,
    title: 'Delivery story',
    repoId: 'docs'
  },
  linkedTaskSourceContext: {
    kind: 'task-source',
    provider: 'github',
    projectId: 'github:owner/docs',
    hostId: 'local',
    repoId: 'docs',
    providerIdentity: { provider: 'github', owner: 'owner', repo: 'docs' }
  },
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  createdAt: 1,
  updatedAt: 1,
  lastActivityAt: 1
}
export const group: ProjectGroup = {
  id: 'engineering',
  name: 'Engineering',
  parentPath: '/projects',
  parentGroupId: null,
  createdFrom: 'manual',
  tabOrder: 0,
  isCollapsed: false,
  color: null,
  createdAt: 1,
  updatedAt: 1
}
export function repo(id: string): Repo {
  return {
    id,
    path: `/projects/${id}`,
    displayName: id,
    badgeColor: '',
    kind: 'git',
    addedAt: 1,
    projectGroupId: group.id,
    upstream: { owner: 'owner', repo: id }
  }
}

export type Child = Worktree & { workspaceLineage: WorkspaceLineage }
type RoutingContext = Parameters<typeof previewBotTaskWorkspace>[1]
export function child(name: string, repoId = 'delivery', parentId = 'story'): Child {
  const id = `${repoId}::/worktrees/${name}`
  return {
    ...folderWorkspaceToWorktree({ ...folder, linkedTask: null }),
    id,
    repoId,
    path: `/worktrees/${name}`,
    branch: `refs/heads/${name}`,
    displayName: name,
    instanceId: name,
    workspaceLineage: {
      childWorkspaceKey: `worktree:${id}`,
      childInstanceId: name,
      parentWorkspaceKey: `folder:${parentId}`,
      parentInstanceId: parentId,
      origin: 'cli',
      capture: { source: 'explicit-cli-flag', confidence: 'explicit' },
      createdAt: 1
    }
  }
}

export function routingFixture(folders = [folder], children: Child[] = []) {
  const db = new OrchestrationDb(':memory:')
  const items = BotItemsStore.open(':memory:')
  const close = () => {
    items.dispose()
    db.close()
  }
  const repos = [repo('docs'), repo('delivery')]
  const retainedRepos: Repo[] = []
  const settings: { includeHiddenProjects?: boolean } = {}
  const addItem = (url: string | null, ownerBotId = 'bot-1') =>
    items.add(
      {
        ownerBotId,
        chatId: 'home',
        title: 'Ship the story',
        status: 'planned',
        source: { kind: 'home', title: null },
        links: url ? [{ kind: 'url', ref: url }] : []
      },
      { kind: 'bot', botId: ownerBotId, chatId: 'home' }
    )
  addItem(ISSUE)
  const row = (selector: string) => {
    const id = selector.replace(/^id:/, '')
    const match = children.find((entry) => entry.id === id || selector === `path:${entry.path}`)
    if (!match) {
      throw new Error('selector_not_found')
    }
    return match
  }
  const context = (sessionId: string): RoutingContext => {
    const supplied = {
      orchestrationCaller: { sessionId },
      runtime: {
        getExistingOrchestrationDb: () => db,
        getExistingOrchestrationDbForReceipts: () => db,
        getOrchestrationDbForReceipts: () => db,
        getOrchestrationDb: () => db,
        requireStore: () => ({ getSettings: () => settings }),
        getTerminalPaneKey: () => null,
        botItems: {
          store: () => ({
            byNumber: async (n: number) => items.byNumber(n),
            get: async (uid: string) => items.get(uid),
            links: async (uid: string) => items.links(uid),
            ownedTaskLinks: async (botId: string) => items.ownedTaskLinks(botId)
          })
        },
        listVisibleProjectGroups: () => [group],
        listVisibleFolderWorkspaces: () => folders,
        listVisibleRepos: () => repos,
        showRepo: async (target: RuntimeRepoSelector) => {
          const selector = typeof target === 'string' ? target : target.selector
          const matches = [...repos, ...retainedRepos].filter(
            (entry) =>
              (typeof target === 'string' || target.hostId === getRepoExecutionHostId(entry)) &&
              [`id:${entry.id}`, `name:${entry.displayName}`, `path:${entry.path}`].includes(
                selector
              )
          )
          if (matches.length !== 1) {
            throw new Error(matches.length ? 'selector_ambiguous' : 'repo_not_found')
          }
          return matches[0]
        },
        listWorkspaceLineage: async () =>
          Object.fromEntries(
            children.map((entry) => [
              entry.workspaceLineage.childWorkspaceKey,
              entry.workspaceLineage
            ])
          ),
        findWorkspaceReferences: async () => ({ matches: [] }),
        showManagedWorktree: async (selector: string) => row(selector),
        showManagedTerminalWorkspace: async (selector: string) => {
          const selected = folders.find((entry) => selector === `folder:${entry.id}`)
          return selected ? folderWorkspaceToWorktree(selected) : row(selector)
        }
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture implements the catalog and DB reads used by the resolver.
    return supplied as unknown as RoutingContext
  }
  let createdCount = 0
  const start = vi.fn(async (input: WorkerStartInput, mutationReceipt?: WorkerStartMutation) => {
    const { dispatch } = db.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: 5,
      taskId: db.createTask({ runId: 'run_legacy_local', spec: 'Delivery brief' }).id,
      startOptions: { taskWorkspaceDelivery: input.taskWorkspaceDelivery },
      mutationReceipt,
      originRef: input.origin
    })
    const workspace = input.taskWorkspaceDelivery?.placement.workspace
    const created =
      workspace?.kind === 'new-child'
        ? child(createdCount++ ? `created-${createdCount}` : 'created', workspace.repoId)
        : undefined
    if (created) {
      const reference = input.taskWorkspaceReference
      children.push(reference ? { ...created, linkedItems: [reference] } : created)
    }
    db.recordWorkerStage({
      dispatchId: dispatch.id,
      stage: 'worktree_created',
      worktreeId: created?.id ?? input.worktree?.replace(/^id:/, ''),
      ...(created ? { effects: [{ kind: 'worktree', id: created.id, name: 'Created child' }] } : {})
    })
    db.markWorkerDispatchReady(dispatch.id)
    return { dispatchId: dispatch.id, state: 'ready' }
  })
  return { context, start, db, repos, retainedRepos, addItem, items, settings, close }
}

export const request = (
  scope: 'folder' | 'repo'
): WorkerStartInput & Pick<Parameters<typeof previewBotTaskWorkspace>[0], 'taskWorkspace'> => ({
  from: 'home',
  origin: 'bot-item:1',
  spec: 'Delivery brief',
  taskWorkspace: { scope, delivery: 'implementation' }
})
