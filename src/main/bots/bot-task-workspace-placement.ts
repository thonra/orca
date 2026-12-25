import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../shared/execution-host/execution-host'
import { hostQualifiedRepoSelector } from '../runtime/workspaces/catalog/runtime-repo-selector'
import { folderWorkspaceToWorktree } from '../../shared/folder-workspaces/folder-workspace-worktree'
import { isFolderRepo } from '../../shared/repository/repo-kind'
import { withoutHiddenRepos } from '../../shared/project/catalog/hidden-projects'
import type {
  TaskWorkspacePlacement,
  TaskWorkspaceRoutingInput
} from '../../shared/rpc-contract/orchestration/task-workspace-routing-params'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  reusableTaskChild,
  selectedTaskChild,
  type TaskWorktreeClaim
} from './bot-task-workspace-child-selection'
import {
  repoMatchesBotTaskProject,
  workspaceMatchesBotTask,
  type BotTaskReference
} from './bot-task-workspace-reference'
import {
  foldersLinkedByChildren,
  isTaskChild,
  listTaskChildren,
  showChild,
  type TaskWorkspaceChildRuntime
} from './bot-task-workspace-children'
import {
  describeFolders,
  describeGroups,
  describeRepos,
  groupForFolder,
  groupsOnRepoHosts,
  isInTaskGroup,
  preferRepoGroups
} from './bot-task-workspace-groups'

type PlacementRuntime = Pick<
  OrcaRuntimeService,
  | 'listVisibleProjectGroups'
  | 'listVisibleFolderWorkspaces'
  | 'listVisibleRepos'
  | 'showManagedTerminalWorkspace'
  | 'showRepo'
> &
  TaskWorkspaceChildRuntime

type PlacementInput = TaskWorkspaceRoutingInput & {
  repo?: string
  worktree?: string
}

function refuse(message: string): never {
  throw new OrchestrationError('invalid_argument', message, { effectsApplied: false })
}

export async function resolveBotTaskWorkspace(
  runtime: PlacementRuntime,
  input: PlacementInput,
  task: {
    reference?: BotTaskReference
    itemId?: string
    itemIds: readonly string[]
    itemNumber?: number
    label: string
    includeHiddenProjects: boolean
    claimOf(id: string, hostId: ExecutionHostId): TaskWorktreeClaim
  }
): Promise<{ placement: TaskWorkspacePlacement; reason: string }> {
  const { reference, label } = task
  const createsChild = input.worktree === 'new-child'
  const worktree = createsChild ? undefined : input.worktree
  const groups = runtime.listVisibleProjectGroups()
  const worktreeFolder = worktree && folderIdOfSelector(worktree)
  const folderSelector = input.folder ?? (worktreeFolder ? worktree : undefined)
  const folderId = folderSelector && folderIdOfSelector(folderSelector)
  if (folderSelector && !folderId) {
    refuse('Select the task Folder with folder:<id>.')
  }
  if (input.scope === 'folder' && (input.repo || (input.worktree && !worktreeFolder))) {
    refuse(
      'Folder scope runs in the task Folder. Use --task-scope repo to select or create a repo worktree.'
    )
  }
  if (worktreeFolder && folderId && worktreeFolder !== folderId) {
    refuse('--worktree and --task-folder must select the same Folder for folder scope.')
  }
  if (input.scope === 'repo' && worktreeFolder) {
    refuse('Use --task-folder to select the parent Folder for repo scope.')
  }
  const selectedGroup = input.group && groups.filter((group) => group.id === input.group)
  if (selectedGroup && !selectedGroup.length) {
    refuse(
      `Group ${input.group} was not found. Choose from ${describeGroups(groups) || 'the Groups on this Orca'}.`
    )
  }
  // Keep the full catalog for explicit selectors and exclude retained migration sources.
  const repos = runtime.listVisibleRepos().filter((repo) => !isFolderRepo(repo))
  const folders = runtime.listVisibleFolderWorkspaces().flatMap((row) => {
    const group = groupForFolder(row, groups)
    return group &&
      !row.isArchived &&
      (!input.group || group.id === input.group) &&
      (!folderId || row.id === folderId)
      ? [{ row, group }]
      : []
  })
  const repoFolders = folderId
    ? folders
    : folders.filter(({ row }) => row.botTaskItemId && task.itemIds.includes(row.botTaskItemId))
  const explicitHost =
    repoFolders.length === 1
      ? repoFolders[0]?.group.hostId
      : selectedGroup && selectedGroup.length === 1
        ? getRepoExecutionHostId(selectedGroup[0]!)
        : undefined
  const explicitRepo = input.repo
    ? await runtime.showRepo(hostQualifiedRepoSelector(input.repo, explicitHost))
    : undefined
  const project = reference?.project
  if (
    explicitRepo &&
    !repos.some(
      (repo) =>
        repo.id === explicitRepo.id &&
        repo.path === explicitRepo.path &&
        getRepoExecutionHostId(repo) === getRepoExecutionHostId(explicitRepo)
    )
  ) {
    refuse(`Repo ${explicitRepo.displayName} must be an eligible Git Project in Orca’s catalog.`)
  }
  if (explicitRepo && project && !repoMatchesBotTaskProject(explicitRepo, project)) {
    refuse(
      `Repo ${explicitRepo.displayName} does not match the repository in ${reference?.url ?? 'the task scope'}.`
    )
  }
  const discoveryRepos = worktree || task.includeHiddenProjects ? repos : withoutHiddenRepos(repos)
  const relevantRepos = explicitRepo
    ? [explicitRepo]
    : project
      ? discoveryRepos.filter((repo) => repoMatchesBotTaskProject(repo, project))
      : []
  const eligible = folders.filter(
    ({ row }) => !row.botTaskItemId || !task.itemId || row.botTaskItemId === task.itemId
  )
  let candidates = eligible.filter(
    ({ row }) =>
      (row.botTaskItemId && task.itemIds.includes(row.botTaskItemId)) ||
      (reference
        ? workspaceMatchesBotTask(folderWorkspaceToWorktree(row), reference)
        : Boolean(folderId))
  )
  if (reference && !candidates.length && eligible.length) {
    candidates = await foldersLinkedByChildren(runtime, reference, eligible)
  }
  if (input.scope === 'repo' && relevantRepos.length && !folderId) {
    const localFolders = candidates.filter(({ group }) =>
      relevantRepos.some((repo) => getRepoExecutionHostId(repo) === group.hostId)
    )
    const inGroup =
      explicitRepo || worktree
        ? []
        : localFolders.filter(({ group }) =>
            relevantRepos.some((repo) => isInTaskGroup(repo, group, groups))
          )
    candidates = inGroup.length > 0 ? inGroup : localFolders
  }
  if (candidates.length > 1) {
    refuse(
      `Multiple task Folders match ${label}. Use --task-folder to select one: ${describeFolders(candidates)}.`
    )
  }
  const folder = candidates[0]
  if (!folder) {
    const onRepoHost = groupsOnRepoHosts(selectedGroup || groups, relevantRepos)
    if (input.scope === 'repo' && relevantRepos.length && selectedGroup && !onRepoHost.length) {
      refuse(`Select a Group on the same execution host as ${describeRepos(relevantRepos)}.`)
    }
    const expected =
      selectedGroup && (input.scope === 'folder' || !relevantRepos.length)
        ? selectedGroup
        : explicitRepo
          ? onRepoHost
          : preferRepoGroups(onRepoHost, relevantRepos)
    const where = expected.length
      ? ` in ${describeGroups(expected)}`
      : '. Select its Group with --group'
    const link = reference
      ? `Attach ${reference.url} with orca reference add <full-task-url> --worktree folder:<id>, then retry.`
      : 'Retry with --task-folder folder:<id>.'
    if (folderId) {
      refuse(
        `Folder folder:${folderId} is missing, archived, or does not belong to ${label}${where}. Select a live Folder. ${link}`
      )
    }
    const taskFlag =
      task.itemNumber !== undefined
        ? `--item ${task.itemNumber}`
        : '--task-reference <full-task-url>'
    const choose =
      expected.length > 1
        ? 'Select its Group and try again with --group <id>.'
        : `Create or reuse it with orca worktree create-folder --group <id> --name <task-name> ${taskFlag}, then pass --task-folder folder:<id>.`
    refuse(`No task Folder was found for ${label}${where}. ${choose}`)
  }

  const parent = `folder:${folder.row.id}` as const
  const openedFolder = await runtime.showManagedTerminalWorkspace(parent, folder.group.hostId)
  if (openedFolder.id !== parent || openedFolder.hostId !== folder.group.hostId) {
    refuse(`Folder ${parent} does not resolve on ${folder.group.hostId}.`)
  }
  const target = { group: folder.group, folder: { selector: parent, name: folder.row.name } }
  if (input.scope === 'folder') {
    return {
      placement: {
        ...target,
        workspace: { kind: 'folder', selector: parent, name: folder.row.name }
      },
      reason: 'Folder scope runs in the task Folder.'
    }
  }

  const selected = worktree ? await showChild(runtime, worktree, folder.group.hostId) : undefined
  if (worktree && (!selected || !isTaskChild(selected, folder))) {
    refuse(
      `Workspace ${worktree} must be a live child of ${parent} on ${folder.group.hostId}. Use --worktree new-child to create one.`
    )
  }
  const possibleRepos =
    relevantRepos.length || project
      ? relevantRepos
      : selected
        ? repos.filter((repo) => repo.id === selected.repoId)
        : []
  const onHost = possibleRepos.filter(
    (repo) =>
      (!selected || selected.repoId === repo.id) &&
      getRepoExecutionHostId(repo) === folder.group.hostId
  )
  const inGroup =
    explicitRepo || selected
      ? []
      : onHost.filter((repo) => isInTaskGroup(repo, folder.group, groups))
  const targets = inGroup.length > 0 ? inGroup : onHost
  if (targets.length !== 1) {
    refuse(
      targets.length
        ? `Multiple repos match ${label}. Use --repo to select one: ${describeRepos(targets)}.`
        : `No eligible Git repo matches ${label} on ${folder.group.hostId}. ${reference ? 'Check --repo and the task URL.' : 'Use orca repo list to find a registered Git Project there, then pass --repo <selector>.'}`
    )
  }
  const repo = targets[0]!
  const claimOf = (id: string) => task.claimOf(id, folder.group.hostId)
  const { child, reason } = createsChild
    ? { child: undefined, reason: 'Requested with --worktree new-child.' }
    : selected
      ? selectedTaskChild(selected, { reference, label, claim: claimOf(selected.id) }, parent)
      : reusableTaskChild(
          await listTaskChildren(runtime, folder, repo.id),
          { reference, label, claimOf: (row) => claimOf(row.id) },
          parent
        )
  if (child) {
    const selector = `id:${child.id}`
    const resolved = await runtime.showManagedTerminalWorkspace(selector, folder.group.hostId)
    if (
      resolved.hostId !== folder.group.hostId ||
      resolved.id !== child.id ||
      resolved.instanceId !== child.instanceId
    ) {
      refuse(
        `Workspace ${selector} does not resolve to the selected child on ${folder.group.hostId}.`
      )
    }
    return {
      placement: {
        ...target,
        workspace: { kind: 'worktree', selector, name: child.displayName, repoId: repo.id }
      },
      reason
    }
  }
  const creationRepo = await runtime.showRepo(
    hostQualifiedRepoSelector(`id:${repo.id}`, folder.group.hostId)
  )
  if (creationRepo.id !== repo.id || getRepoExecutionHostId(creationRepo) !== folder.group.hostId) {
    refuse(`Repo id:${repo.id} does not resolve on ${folder.group.hostId}.`)
  }
  return {
    placement: {
      ...target,
      workspace: { kind: 'new-child', parent, repoId: repo.id, repoName: repo.displayName }
    },
    reason
  }
}
