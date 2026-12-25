import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  canReuseBotTaskWorkspace,
  workspaceMatchesBotTask,
  type BotTaskReference
} from './bot-task-workspace-reference'

/** Who earlier task deliveries say a worktree belongs to; undefined: no delivery used it. */
export type TaskWorktreeClaim = 'this-task' | 'another-task' | undefined

type TaskChild = Awaited<ReturnType<OrcaRuntimeService['showManagedWorktree']>>

const LISTED_UNLINKED_CHILDREN = 3

function refuse(message: string): never {
  throw new OrchestrationError('invalid_argument', message, { effectsApplied: false })
}

export function selectedTaskChild(
  child: TaskChild,
  task: { reference?: BotTaskReference; label: string; claim: TaskWorktreeClaim },
  parent: string
): { child: TaskChild; reason: string } {
  if (task.claim === 'another-task' || !canReuseBotTaskWorkspace(child, task.reference)) {
    refuse(
      `Workspace id:${child.id} is linked to another task. Select a child of ${parent} for ${task.label}, or use --worktree new-child to create one.`
    )
  }
  return { child, reason: 'Selected with --worktree.' }
}

/** Picks a child only on evidence it is this task's: its link, or an earlier delivery that used it. */
export function reusableTaskChild(
  children: readonly TaskChild[],
  task: {
    reference?: BotTaskReference
    label: string
    claimOf(child: TaskChild): TaskWorktreeClaim
  },
  parent: string
): { child?: TaskChild; reason: string } {
  const available = children
    .map((child) => ({ child, claim: task.claimOf(child) }))
    .filter(
      ({ child, claim }) =>
        claim !== 'another-task' && canReuseBotTaskWorkspace(child, task.reference)
    )
  const linked = available.filter(({ child }) => workspaceMatchesBotTask(child, task.reference))
  const matches = linked.length ? linked : available.filter(({ claim }) => claim === 'this-task')
  if (matches.length > 1) {
    refuse(
      `Multiple child worktrees match ${task.label}. Use --worktree to select one: ${matches.map(({ child }) => `id:${child.id}`).join(', ')}. Or use --worktree new-child to create another.`
    )
  }
  const child = matches[0]?.child
  if (child) {
    return {
      child,
      reason: linked.length
        ? `It is linked to ${task.reference?.url}.`
        : `An earlier delivery for ${task.label} used it.`
    }
  }
  const listed = available.slice(0, LISTED_UNLINKED_CHILDREN).map((row) => `id:${row.child.id}`)
  const more = available.length - listed.length
  return {
    reason: [
      `No worktree under ${parent} is linked to ${task.label} or was used for it.`,
      ...(listed.length
        ? [
            `To work in an unlinked one, use --worktree with ${listed.join(', ')}${more ? ` or one of ${more} more` : ''}.`
          ]
        : [])
    ].join(' ')
  }
}
