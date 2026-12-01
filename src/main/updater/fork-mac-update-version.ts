import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import {
  isForkMacReleaseBuild,
  LAMBDA_MAC_RELEASE_MARKER,
  parseLambdaMacRelease,
  type LambdaMacRelease
} from '../../shared/updater/fork-mac-release'

declare const ORCA_FORK_MAC_UPDATE_VERSION: string | null

export function isPackagedForkMacRelease(): boolean {
  return process.platform === 'darwin' && app.isPackaged && isForkMacReleaseBuild()
}

export async function getLambdaMacRelease(): Promise<LambdaMacRelease | null> {
  if (
    !isPackagedForkMacRelease() ||
    process.arch !== 'arm64' ||
    typeof ORCA_FORK_MAC_UPDATE_VERSION !== 'string'
  ) {
    return null
  }
  try {
    const release = parseLambdaMacRelease(
      await readFile(join(process.resourcesPath, LAMBDA_MAC_RELEASE_MARKER), 'utf8')
    )
    return release?.version === ORCA_FORK_MAC_UPDATE_VERSION ? release : null
  } catch {
    return null
  }
}
