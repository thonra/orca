import { join } from 'node:path'
import { compareAppVersions } from '../../app-lifecycle/identity/app-version'
import { isAppleTeamId, lambdaMacTagVersion } from '../../updater/fork-mac-release'

export const SERVE_UPDATE_HANDOFF_PATH_ENV = 'ORCA_SERVE_UPDATE_HANDOFF_PATH'
// The AppImage a Linux supervisor restarts from once replaced; empty when it watches none.
export const SERVE_APPIMAGE_RELAUNCH_ENV = 'ORCA_SERVE_APPIMAGE_RELAUNCH'
export const SERVE_UPDATE_HANDOFF_FILE = 'serve-update-handoff.json'

export type LambdaServeUpdate = { fromTag: string; targetTag: string; teamId: string }
type OwnedLambdaServeUpdate = LambdaServeUpdate & { ownerPid: number; endpoint?: string }

export type ServeUpdateHandoffState = { lambda?: OwnedLambdaServeUpdate } & (
  | {
      schemaVersion: 1
      phase: 'install-requested'
      fromVersion: string
      targetVersion: string
      servingPid: number
    }
  | {
      schemaVersion: 1
      phase: 'failed'
      fromVersion: string
      targetVersion: string
      servingPid: number
      reason: string
    }
  | {
      schemaVersion: 1
      phase: 'completed'
      fromVersion: string
      targetVersion: string
      servingPid: number
      runtimeId: string
    }
)

export type ServeSupervisorMessage = {
  type: 'orca:serve-ready'
  version: string
  runtimeId: string
  lambda?: { tag: string; teamId: string; endpoint?: string }
}

/** Extract the port from the runtime's bound WebSocket endpoint, including the default ws port. */
export function getServeUpdatePort(endpoint: unknown): number | null {
  if (typeof endpoint !== 'string') {
    return null
  }
  const url = URL.parse(endpoint)
  return url?.protocol === 'ws:' &&
    !url.username &&
    !url.password &&
    url.pathname === '/' &&
    !url.search &&
    !url.hash &&
    url.port !== '0'
    ? Number(url.port || '80')
    : null
}

export function getServeUpdateHandoffPath(userDataPath: string): string {
  return join(userDataPath, SERVE_UPDATE_HANDOFF_FILE)
}

export function parseServeUpdateHandoffState(value: unknown): ServeUpdateHandoffState | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const state = value as Record<string, unknown>
  if (
    state.schemaVersion !== 1 ||
    !['install-requested', 'failed', 'completed'].includes(String(state.phase)) ||
    typeof state.fromVersion !== 'string' ||
    state.fromVersion.length === 0 ||
    typeof state.targetVersion !== 'string' ||
    state.targetVersion.length === 0 ||
    !Number.isInteger(state.servingPid) ||
    (state.servingPid as number) <= 0 ||
    (state.lambda !== undefined &&
      !validLambdaHandoff(state.lambda, state.fromVersion, state.targetVersion)) ||
    (state.phase === 'failed' && typeof state.reason !== 'string') ||
    (state.phase === 'completed' &&
      (typeof state.runtimeId !== 'string' || state.runtimeId.length === 0))
  ) {
    return null
  }
  return state as ServeUpdateHandoffState
}

function validLambdaHandoff(value: unknown, fromVersion: string, targetVersion: string): boolean {
  if (!value || typeof value !== 'object') {
    return false
  }
  return (
    'fromTag' in value &&
    typeof value.fromTag === 'string' &&
    lambdaMacTagVersion(value.fromTag) === fromVersion &&
    'targetTag' in value &&
    typeof value.targetTag === 'string' &&
    lambdaMacTagVersion(value.targetTag) === targetVersion &&
    compareAppVersions(fromVersion, targetVersion) < 0 &&
    'teamId' in value &&
    isAppleTeamId(value.teamId) &&
    (!('endpoint' in value) || getServeUpdatePort(value.endpoint) !== null) &&
    'ownerPid' in value &&
    typeof value.ownerPid === 'number' &&
    Number.isSafeInteger(value.ownerPid) &&
    value.ownerPid > 0
  )
}

export function parseServeSupervisorMessage(value: unknown): ServeSupervisorMessage | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const message = value as Record<string, unknown>
  if (
    message.type !== 'orca:serve-ready' ||
    typeof message.version !== 'string' ||
    message.version.length === 0 ||
    typeof message.runtimeId !== 'string' ||
    message.runtimeId.length === 0 ||
    (message.lambda !== undefined && !validLambdaReadiness(message.lambda))
  ) {
    return null
  }
  return message as ServeSupervisorMessage
}

function validLambdaReadiness(value: unknown): boolean {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'tag' in value &&
    typeof value.tag === 'string' &&
    lambdaMacTagVersion(value.tag) &&
    'teamId' in value &&
    isAppleTeamId(value.teamId) &&
    (!('endpoint' in value) || getServeUpdatePort(value.endpoint) !== null)
  )
}
