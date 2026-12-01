declare const ORCA_FORK_MAC_RELEASE: boolean

export const FORK_MAC_RELEASE_REPO = 'thonra/orca'
export const FORK_MAC_RELEASES_URL = `https://github.com/${FORK_MAC_RELEASE_REPO}/releases`
const TAG_PATTERN = /^lambda-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-[0-9a-f]{12}$/
export const LAMBDA_MAC_RELEASE_MARKER = 'fork-mac-release'
export const LAMBDA_MAC_BUNDLE_ID = 'com.stablyai.orca'
export const LAMBDA_SERVE_UPDATE_ENV = 'ORCA_SERVE_LAMBDA_UPDATE'

export type LambdaMacRelease = { tag: string; version: string; teamId: string }

export function isForkMacReleaseBuild(): boolean {
  return typeof ORCA_FORK_MAC_RELEASE === 'boolean' && ORCA_FORK_MAC_RELEASE
}

export function lambdaMacTagVersion(tag: string): string | null {
  const version = TAG_PATTERN.exec(tag)?.[1]
  return version && version.split('.').every((part) => Number.isSafeInteger(Number(part)))
    ? version
    : null
}

export function isAppleTeamId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z0-9]{10}$/.test(value)
}

export function parseLambdaMacRelease(text: string): LambdaMacRelease | null {
  const match = /^developer-id:([^:]+):([^:]+)$/.exec(text.trim())
  if (!match) {
    return null
  }
  const [, tag, teamId] = match
  const version = lambdaMacTagVersion(tag)
  return version && isAppleTeamId(teamId) ? { tag, version, teamId } : null
}
