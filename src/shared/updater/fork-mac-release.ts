import { valid } from 'semver'

declare const ORCA_FORK_MAC_RELEASE: boolean

export const FORK_MAC_RELEASE_REPO = 'thonra/orca'
export const FORK_MAC_RELEASES_URL = `https://github.com/${FORK_MAC_RELEASE_REPO}/releases`
const TAG_PATTERN = /^f-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-[0-9a-f]{12}$/

export function isForkMacReleaseBuild(): boolean {
  return typeof ORCA_FORK_MAC_RELEASE === 'boolean' && ORCA_FORK_MAC_RELEASE
}

export function forkMacTagVersion(tag: string): string | null {
  const version = TAG_PATTERN.exec(tag)?.[1]
  return version ? valid(version) : null
}
