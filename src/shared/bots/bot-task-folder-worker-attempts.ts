import type { BotTaskFolderWorkspace } from './bot-chat-tree'
import type { BotChatTreePlaced } from './bot-chat-tree-model'

export type BotTaskFolderAttempt = {
  originalDispatchId: string
  workspace: BotTaskFolderWorkspace
}
type ResolvedAttempt = BotTaskFolderAttempt & { depth: number }

/** Follow retry and continuation links only within this bot's authorized chat tree. */
export function botTaskFolderWorkerAttempts(
  placed: readonly BotChatTreePlaced[],
  origins: ReadonlyMap<string, BotTaskFolderWorkspace>
): Map<string, BotTaskFolderAttempt> {
  if (origins.size === 0) {
    return new Map()
  }
  const entries = new Map(placed.map((entry) => [entry.dispatch.id, entry]))
  const resolved = new Map<string, ResolvedAttempt | null>()
  const latest = new Map<string, { entry: BotChatTreePlaced; attempt: ResolvedAttempt }>()
  for (const entry of placed) {
    const chain: BotChatTreePlaced[] = []
    const seen = new Set<string>()
    let current: BotChatTreePlaced | undefined = entry
    let attempt: ResolvedAttempt | null = null
    while (current) {
      const { id, worktreeId, serverEnvironmentId } = current.dispatch
      const previousAttemptId: string | undefined = current.dispatch.previousAttemptId
      if (seen.has(id) || worktreeId !== entry.dispatch.worktreeId || serverEnvironmentId) {
        break
      }
      const known = resolved.get(id)
      if (known !== undefined) {
        attempt = known
        break
      }
      const workspace = origins.get(id)
      if (workspace?.worktreeId === worktreeId) {
        attempt = { originalDispatchId: id, workspace, depth: 0 }
        resolved.set(id, attempt)
        break
      }
      chain.push(current)
      seen.add(id)
      current = previousAttemptId ? entries.get(previousAttemptId) : undefined
    }
    for (const step of chain.toReversed()) {
      attempt =
        attempt && step.dispatch.attemptHostId === attempt.workspace.hostId
          ? { ...attempt, depth: attempt.depth + 1 }
          : null
      resolved.set(step.dispatch.id, attempt)
    }
    if (attempt) {
      const before = latest.get(attempt.originalDispatchId)
      // A successor is the worker's visible attempt even if the earlier task finished later.
      if (
        !before ||
        attempt.depth > before.attempt.depth ||
        (attempt.depth === before.attempt.depth && entry.dispatch.at >= before.entry.dispatch.at)
      ) {
        latest.set(attempt.originalDispatchId, { entry, attempt })
      }
    }
  }
  return new Map([...latest.values()].map(({ entry, attempt }) => [entry.dispatch.id, attempt]))
}
