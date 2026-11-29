import { getRepoExecutionHostId } from '../../shared/execution-host/execution-host'
import { folderWorkspaceToWorktree } from '../../shared/folder-workspaces/folder-workspace-worktree'
import { isRepoHidden } from '../../shared/project/catalog/hidden-projects'
import { hasProjectGroup } from '../../shared/project/groups/project-group-membership'
import type { ProjectGroup } from '../../shared/project/groups/project-group-types'
import type { Repo } from '../../shared/repository/repo-types'
import { isFolderRepo } from '../../shared/repository/repo-kind'
import type {
  TaskWorkspacePlacement,
  TaskWorkspaceRoutingInput
} from '../../shared/rpc-contract/orchestration/task-workspace-routing-params'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import { splitWorktreeId } from '../../shared/worktree/id'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  canReuseBotTaskWorkspace,
  repoMatchesBotTaskProject,
  workspaceMatchesBotTask,
  type BotTaskReference
} from './bot-task-workspace-reference'
import {
  foldersLinkedByChildren,
  isTaskChild,
  showChild,
  type TaskFolder,
  type TaskWorkspaceChildRuntime
} from './bot-task-workspace-children'
import { groupForFolder, isInTaskGroup } from './bot-task-workspace-groups'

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

function describeFolders(folders: readonly TaskFolder[]): string {
  return folders
    .map(({ row, group }) => `${group.name} / ${row.name} (folder:${row.id}, ${group.hostId})`)
    .join(', ')
}

function describeGroups(groups: readonly ProjectGroup[]): string {
  return groups.map((row) => `${row.name} (${row.id}, ${getRepoExecutionHostId(row)})`).join(', ')
}

function describeRepos(repos: readonly Repo[]): string {
  return repos
    .map((row) => `${row.displayName} (id:${row.id}, ${getRepoExecutionHostId(row)})`)
    .join(', ')
}

export async function resolveBotTaskWorkspace(
  runtime: PlacementRuntime,
  input: PlacementInput,
  task: { reference?: BotTaskReference; label: string; folderName: string }
): Promise<TaskWorkspacePlacement> {
  const { reference, label } = task
  const groups = runtime.listVisibleProjectGroups()
  const worktreeFolder = input.worktree && folderIdOfSelector(input.worktree)
  const folderSelector = input.folder ?? (worktreeFolder ? input.worktree : undefined)
  const folderId = folderSelector && folderIdOfSelector(folderSelector)
  if (folderSelector && !folderId) {
    refuse('Select the task Folder with folder:<id>.')
  }
  if (input.scope === 'folder' && (input.repo || (input.worktree && !worktreeFolder))) {
    refuse('Folder scope runs in the task Folder. Use repo scope to select a repo worktree.')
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
  const repos = runtime
    .listVisibleRepos()
    .filter((repo) => !isFolderRepo(repo) && !isRepoHidden(repo))
  const explicitRepo = input.repo ? await runtime.showRepo(input.repo) : undefined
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
    refuse(`Repo ${explicitRepo.displayName} must be a visible Git Project.`)
  }
  if (explicitRepo && project && !repoMatchesBotTaskProject(explicitRepo, project)) {
    refuse(
      `Repo ${explicitRepo.displayName} does not match the repository in ${reference?.url ?? 'the task scope'}.`
    )
  }
  const relevantRepos = explicitRepo
    ? [explicitRepo]
    : project
      ? repos.filter((repo) => repoMatchesBotTaskProject(repo, project))
      : []
  const eligible = runtime.listVisibleFolderWorkspaces().flatMap((row) => {
    const group = groupForFolder(row, groups)
    return group &&
      !row.isArchived &&
      (!input.group || group.id === input.group) &&
      (!folderId || row.id === folderId)
      ? [{ row, group }]
      : []
  })
  let candidates = reference
    ? eligible.filter(({ row }) =>
        workspaceMatchesBotTask(folderWorkspaceToWorktree(row), reference)
      )
    : folderId
      ? eligible
      : []
  if (reference && !candidates.length && eligible.length) {
    candidates = await foldersLinkedByChildren(runtime, reference, eligible)
  }
  if (input.scope === 'repo' && relevantRepos.length && !folderId) {
    const localFolders = candidates.filter(({ group }) =>
      relevantRepos.some((repo) => getRepoExecutionHostId(repo) === group.hostId)
    )
    const inGroup =
      explicitRepo || input.worktree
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
    const groupOptions = selectedGroup || groups
    const onRepoHost = groupOptions.filter((group) =>
      relevantRepos.some((repo) => getRepoExecutionHostId(repo) === getRepoExecutionHostId(group))
    )
    if (input.scope === 'repo' && relevantRepos.length && selectedGroup && !onRepoHost.length) {
      refuse(`Select a Group on the same execution host as ${describeRepos(relevantRepos)}.`)
    }
    const matchingGroups = onRepoHost.filter((group) =>
      relevantRepos.some(
        (repo) =>
          getRepoExecutionHostId(repo) === getRepoExecutionHostId(group) &&
          hasProjectGroup(repo, group.id)
      )
    )
    const expected =
      selectedGroup && (input.scope === 'folder' || !relevantRepos.length)
        ? selectedGroup
        : !explicitRepo && matchingGroups.length
          ? matchingGroups
          : onRepoHost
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
    const choose =
      expected.length > 1
        ? 'Select its Group and try again with --group <id>.'
        : `Select a live Folder or create one for "${task.folderName}" with orca worktree create-folder --group <id> --name <name>.`
    refuse(`No task Folder was found for ${label}${where}. ${choose} ${link}`)
  }

  const parent = `folder:${folder.row.id}` as const
  const openedFolder = await runtime.showManagedTerminalWorkspace(parent)
  if (openedFolder.id !== parent || openedFolder.hostId !== folder.group.hostId) {
    refuse(`Folder ${parent} does not resolve on ${folder.group.hostId}.`)
  }
  const placement = { group: folder.group, folder: { selector: parent, name: folder.row.name } }
  if (input.scope === 'folder') {
    return { ...placement, workspace: { kind: 'folder', selector: parent, name: folder.row.name } }
  }

  const selected = input.worktree
    ? await showChild(runtime, input.worktree, folder.group.hostId)
    : undefined
  if (input.worktree && (!selected || !isTaskChild(selected, folder))) {
    refuse(
      `Workspace ${input.worktree} must be a live child of ${parent} on ${folder.group.hostId}.`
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
        : `No eligible Git repo matches ${label} on ${folder.group.hostId}. Check --repo and the task URL.`
    )
  }
  const repo = targets[0]!
  const lineage = await runtime.listWorkspaceLineage()
  const worktreeIds = Object.values(lineage).flatMap((edge) => {
    if (edge.parentWorkspaceKey !== parent || !edge.childWorkspaceKey.startsWith('worktree:')) {
      return []
    }
    const id = edge.childWorkspaceKey.slice('worktree:'.length)
    return splitWorktreeId(id)?.repoId === repo.id ? [id] : []
  })
  const children = selected
    ? [selected]
    : (
        await Promise.all(
          worktreeIds.map((id) => showChild(runtime, `id:${id}`, folder.group.hostId))
        )
      ).flatMap((row) => (row && isTaskChild(row, folder) ? [row] : []))
  if (selected && !canReuseBotTaskWorkspace(selected, reference)) {
    refuse(
      `Workspace ${input.worktree} is linked to another task. Select a child of ${parent} for ${label}.`
    )
  }
  const linked = children.filter((row) => workspaceMatchesBotTask(row, reference))
  const usable = linked.length
    ? linked
    : children.filter((row) => canReuseBotTaskWorkspace(row, reference))
  if (usable.length > 1) {
    refuse(
      `Multiple child worktrees match ${label}. Use --worktree to select one: ${usable.map((row) => `id:${row.id}`).join(', ')}.`
    )
  }
  const child = usable[0]
  if (child) {
    const selector = `id:${child.id}`
    const resolved = await runtime.showManagedTerminalWorkspace(selector)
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
      ...placement,
      workspace: { kind: 'worktree', selector, name: child.displayName, repoId: repo.id }
    }
  }
  const creationRepo = await runtime.showRepo(`id:${repo.id}`)
  if (creationRepo.id !== repo.id || getRepoExecutionHostId(creationRepo) !== folder.group.hostId) {
    refuse(`Repo id:${repo.id} does not resolve on ${folder.group.hostId}.`)
  }
  return {
    ...placement,
    workspace: { kind: 'new-child', parent, repoId: repo.id, repoName: repo.displayName }
  }
}
