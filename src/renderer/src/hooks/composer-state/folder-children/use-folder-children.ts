import { useEffect, useMemo, useRef, useState } from 'react'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { runtimeTargetSupportsCapability } from '@/runtime/rpc/compatibility/runtime-target-capability'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import { WORKTREE_CREATE_REQUIRED_FOLDER_PARENT_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { createFolderChild } from './folder-child-create'
import { reconcileFolderChild } from './folder-child-reconciliation'
import type { CreatedFolderTarget } from './folder-child-parent'
import {
  hasFolderChildName,
  createFolderChildDraft,
  isValidFolderChildDraft,
  sameFolderChildProject,
  sameFolderComposerTarget,
  type FolderChildDraft,
  type FolderChildProject,
  type FolderChildResult,
  type FolderComposerSuggestions,
  type FolderComposerTarget
} from './folder-child-draft'

const NO_PROJECTS: readonly Repo[] = []

export function useFolderChildren({
  group,
  repos,
  includeHiddenProject,
  isCancelled
}: {
  group: ProjectGroup | null
  repos: readonly Repo[]
  includeHiddenProject: (repo: Repo) => boolean
  isCancelled: () => boolean
}) {
  const executionHostId = group ? getRepoExecutionHostId(group) : undefined
  const target =
    group && executionHostId ? { projectGroupId: group.id, executionHostId } : undefined
  const [support, setSupport] = useState<{ hostId: string; available: boolean }>()
  const [draft, setDraft] = useState<{ target: FolderComposerTarget; rows: FolderChildDraft[] }>()
  const [results, setResults] = useState<Record<string, FolderChildResult>>({})
  const [parent, setParent] = useState<CreatedFolderTarget>()
  const [parentUncertain, setParentUncertain] = useState(false)
  const [running, setRunning] = useState(false)
  const runningRef = useRef(false)
  const hostKind = parseExecutionHostId(executionHostId)?.kind
  const available = Boolean(
    executionHostId &&
    hostKind !== 'ssh' &&
    support?.hostId === executionHostId &&
    support.available
  )
  const projects = useMemo(() => {
    if (!executionHostId || !available) {
      return NO_PROJECTS
    }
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
  }, [available, executionHostId, includeHiddenProject, repos])
  useEffect(() => {
    if (!executionHostId || hostKind === 'ssh') {
      return
    }
    const route = ipcOrRuntimeTargetForHostId(executionHostId)
    if (!route) {
      return
    }
    let active = true
    void runtimeTargetSupportsCapability(
      route,
      WORKTREE_CREATE_REQUIRED_FOLDER_PARENT_CAPABILITY
    ).then(
      (supported) => {
        if (active) {
          setSupport({ hostId: executionHostId, available: supported })
        }
      },
      () => {
        if (active) {
          setSupport({ hostId: executionHostId, available: false })
        }
      }
    )
    return () => {
      active = false
    }
  }, [executionHostId, hostKind])

  const rows =
    draft && (parent || (target && sameFolderComposerTarget(draft.target, target)))
      ? draft.rows
      : []
  const canEditPlan = Boolean(target && available && !parent && !parentUncertain && !running)
  const canSubmit =
    !parentUncertain &&
    (rows.length === 0 ||
      (available &&
        isValidFolderChildDraft(rows) &&
        rows.every((row) =>
          projects.some((repo) => repo.id === row.project.repoId && repo.path === row.projectPath)
        )))

  function updateRows(transform: (rows: FolderChildDraft[]) => FolderChildDraft[]): void {
    const owner = parent ?? target
    if (!owner || parentUncertain || runningRef.current) {
      return
    }
    setDraft((current) => ({
      target: owner,
      rows: transform(
        current && sameFolderComposerTarget(current.target, owner) ? current.rows : []
      )
    }))
  }

  function add(repoId: string): void {
    const repo = projects.find((candidate) => candidate.id === repoId)
    if (!canEditPlan || !repo) {
      return
    }
    const row = createFolderChildDraft(repo, repo.displayName)
    updateRows((current) => {
      let suffix = 2
      let name = row.name
      while (hasFolderChildName(current, row.project, name)) {
        name = `${row.name}-${suffix++}`
      }
      return [...current, { ...row, name }]
    })
  }

  function suggestions(): FolderComposerSuggestions | undefined {
    if (!target || !canEditPlan) {
      return undefined
    }
    const eligibleProjects: FolderChildProject[] = projects.map((repo) => ({
      repoId: repo.id,
      executionHostId: getRepoExecutionHostId(repo)
    }))
    return {
      target,
      eligibleProjects,
      apply: (guard, patch) => {
        if (!sameFolderComposerTarget(target, guard) || runningRef.current) {
          return
        }
        const additions =
          patch.children?.flatMap((child) => {
            const repo = projects.find(
              (candidate) =>
                candidate.id === child.repoId &&
                getRepoExecutionHostId(candidate) === child.executionHostId
            )
            const name = child.displayName?.trim()
            return repo
              ? [{ row: createFolderChildDraft(repo, name || repo.displayName), useDefault: !name }]
              : []
          }) ?? []
        updateRows((current) => {
          const next = [...current]
          for (const { row, useDefault } of additions) {
            if (
              !next.some(
                (previous) =>
                  sameFolderChildProject(previous.project, row.project) &&
                  (useDefault || previous.name.trim() === row.name)
              )
            ) {
              next.push(row)
            }
          }
          return next
        })
      }
    }
  }

  async function runRow(
    owner: CreatedFolderTarget,
    row: FolderChildDraft,
    previous?: FolderChildResult
  ): Promise<void> {
    setResults((current) => ({ ...current, [row.id]: { kind: 'creating' } }))
    const result =
      previous?.kind === 'unattached' || previous?.kind === 'uncertain'
        ? await reconcileFolderChild(
            owner,
            previous.request,
            previous.kind === 'unattached' ? previous : undefined
          )
        : await createFolderChild(
            owner,
            {
              ...row,
              name: row.name.trim(),
              baseBranch: row.baseBranch?.trim() || undefined,
              requestId: createBrowserUuid()
            },
            isCancelled
          )
    setResults((current) => ({ ...current, [row.id]: result }))
  }

  async function run(
    owner: CreatedFolderTarget,
    planned: readonly FolderChildDraft[]
  ): Promise<void> {
    if (runningRef.current) {
      return
    }
    runningRef.current = true
    setRunning(true)
    if (!parent) {
      setDraft({ target: owner, rows: [...planned] })
    }
    setParent(owner)
    try {
      for (const row of planned) {
        await runRow(owner, row, results[row.id])
      }
    } finally {
      runningRef.current = false
      setRunning(false)
    }
  }

  return {
    target,
    projects,
    rows,
    results,
    parent,
    parentUncertain,
    parentLocked: Boolean(parent || parentUncertain),
    setParentUncertain,
    canSubmit,
    running,
    add,
    suggestions,
    run,
    support: !target
      ? ('unavailable' as const)
      : hostKind === 'ssh'
        ? ('ssh' as const)
        : support?.hostId !== executionHostId
          ? ('checking' as const)
          : available
            ? ('available' as const)
            : ('unavailable' as const),
    edit: (
      id: string,
      updates: Partial<Pick<FolderChildDraft, 'name' | 'baseBranch' | 'setupDecision'>>
    ) =>
      updateRows((current) =>
        current.map((row) =>
          row.id === id && (!parent || results[id]?.kind === 'failed')
            ? { ...row, ...updates }
            : row
        )
      ),
    remove: (id: string) => {
      if (canEditPlan) {
        updateRows((current) => current.filter((row) => row.id !== id))
      }
    },
    retry: async (row: FolderChildDraft): Promise<void> => {
      const result = results[row.id]
      if (
        parent &&
        result &&
        ['failed', 'unattached', 'uncertain'].includes(result.kind) &&
        (result.kind !== 'failed' ||
          (row.name.trim() &&
            !hasFolderChildName(
              rows.filter((other) => other.id !== row.id),
              row.project,
              row.name.trim()
            )))
      ) {
        await run(parent, [row])
      }
    }
  }
}

export type FolderChildrenController = ReturnType<typeof useFolderChildren>
