import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { valid } from 'semver'
import { isForkMacReleaseBuild } from '../../shared/updater/fork-mac-release'

declare const ORCA_FORK_MAC_UPDATE_VERSION: string | null

export function isPackagedForkMacRelease(): boolean {
  return process.platform === 'darwin' && app.isPackaged && isForkMacReleaseBuild()
}

export async function getForkMacUpdateVersion(): Promise<string | null> {
  if (
    !isPackagedForkMacRelease() ||
    process.arch !== 'arm64' ||
    typeof ORCA_FORK_MAC_UPDATE_VERSION !== 'string' ||
    valid(ORCA_FORK_MAC_UPDATE_VERSION) !== ORCA_FORK_MAC_UPDATE_VERSION
  ) {
    return null
  }
  try {
    const mode = await readFile(join(process.resourcesPath, 'fork-mac-release'), 'utf8')
    return mode.trim() === `developer-id:${ORCA_FORK_MAC_UPDATE_VERSION}`
      ? ORCA_FORK_MAC_UPDATE_VERSION
      : null
  } catch {
    return null
  }
}
