import {
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

const RECOVERY_PREFIX = 'orca:bot-team-deployment:'
export type BotTeamDestination = { project: string; computer: string; detail?: string }
export type BotTeamRecovery = {
  id: string
  hostId: ExecutionHostId
  projectGroupId: string
  destination?: BotTeamDestination
}

export function readBotTeamRecovery(): BotTeamRecovery | null {
  try {
    const recoveries = Object.keys(localStorage).filter((key) => key.startsWith(RECOVERY_PREFIX))
    const entries = recoveries.flatMap((key) => {
      const saved = localStorage.getItem(key)
      const entry: {
        id?: unknown
        hostId?: unknown
        projectGroupId?: unknown
        at?: unknown
        destination?: Partial<BotTeamDestination>
      } | null = saved ? JSON.parse(saved) : null
      if (
        typeof entry?.id !== 'string' ||
        typeof entry.hostId !== 'string' ||
        typeof entry.projectGroupId !== 'string' ||
        typeof entry.at !== 'number'
      ) {
        return []
      }
      const host = parseRoutableExecutionHostId(entry.hostId)
      const destination = entry.destination
      return host && host.kind !== 'ssh'
        ? [
            {
              id: entry.id,
              hostId: host.id,
              projectGroupId: entry.projectGroupId,
              at: entry.at,
              destination:
                typeof destination?.project === 'string' && typeof destination.computer === 'string'
                  ? {
                      project: destination.project,
                      computer: destination.computer,
                      detail:
                        typeof destination.detail === 'string' ? destination.detail : undefined
                    }
                  : undefined
            }
          ]
        : []
    })
    return entries.sort((left, right) => right.at - left.at)[0] ?? null
  } catch {
    // Recovery is still available in the open dialog if storage is unavailable.
    return null
  }
}

export function saveBotTeamRecovery(recovery: BotTeamRecovery, finished = false): void {
  try {
    const key = `${RECOVERY_PREFIX}${recovery.id}`
    if (finished) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, JSON.stringify({ ...recovery, at: Date.now() }))
    }
  } catch {
    // The host also keeps the accepted deployment.
  }
}
