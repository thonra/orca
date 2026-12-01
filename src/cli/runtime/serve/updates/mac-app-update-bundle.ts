import { watch, type FSWatcher } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { runProcess } from '@orca/process-host'
import type { LambdaServeUpdate } from '../../../../shared/remote-runtime/serve-supervisor/serve-update-handoff'
import {
  isAppleTeamId,
  LAMBDA_MAC_BUNDLE_ID,
  LAMBDA_MAC_RELEASE_MARKER,
  parseLambdaMacRelease,
  type LambdaMacRelease
} from '../../../../shared/updater/fork-mac-release'

const MAC_BUNDLE_UPDATE_TIMEOUT_MS = 120_000

export function getMacAppBundlePath(executable: string): string | null {
  if (process.platform !== 'darwin') {
    return null
  }
  const macOsDir = dirname(executable)
  const contentsDir = dirname(macOsDir)
  const appBundlePath = dirname(contentsDir)
  return appBundlePath.endsWith('.app') ? appBundlePath : null
}

export async function readLambdaMacBundleRelease(
  executable: string
): Promise<LambdaMacRelease | null> {
  const app = getMacAppBundlePath(executable)
  if (!app) {
    return null
  }
  try {
    const [plist, marker] = await Promise.all([
      readFile(resolve(app, 'Contents', 'Info.plist'), 'utf8'),
      readFile(resolve(app, 'Contents', 'Resources', LAMBDA_MAC_RELEASE_MARKER), 'utf8')
    ])
    const id = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1]
    return id === LAMBDA_MAC_BUNDLE_ID ? parseLambdaMacRelease(marker) : null
  } catch {
    return null
  }
}

export async function verifyInstalledLambda(
  executable: string,
  target: { tag: string; teamId: string }
): Promise<boolean> {
  const app = getMacAppBundlePath(executable)
  if (!app || !isAppleTeamId(target.teamId)) {
    return false
  }
  const release = await readLambdaMacBundleRelease(executable)
  if (release?.tag !== target.tag || release.teamId !== target.teamId) {
    return false
  }
  const requirement = `identifier "${LAMBDA_MAC_BUNDLE_ID}" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "${target.teamId}"`
  try {
    const result = await runProcess({
      program: '/usr/bin/codesign',
      args: ['--verify', '--strict', '-R', `=${requirement}`, app],
      timeoutMs: 10_000
    })
    return result.code === 0 && !result.timedOut
  } catch {
    return false
  }
}

export async function verifyInstalledServeHandoff(
  executable: string,
  lambda: LambdaServeUpdate | undefined,
  expectedReplacement: boolean
): Promise<boolean> {
  if (!lambda) {
    return true
  }
  const { fromTag, targetTag, teamId } = lambda
  return verifyInstalledLambda(executable, {
    tag: expectedReplacement ? targetTag : fromTag,
    teamId
  })
}

export async function waitForMacBundleVersion(
  executable: string,
  targetVersion: string,
  timeoutMs = MAC_BUNDLE_UPDATE_TIMEOUT_MS,
  signal?: AbortSignal,
  lambda?: { tag: string; teamId: string }
): Promise<boolean> {
  const appBundlePath = getMacAppBundlePath(executable)
  if (!appBundlePath) {
    return false
  }
  const infoPlistPath = resolve(appBundlePath, 'Contents', 'Info.plist')
  const matches = async (): Promise<boolean> =>
    lambda
      ? verifyInstalledLambda(executable, lambda)
      : (await readMacBundleVersion(infoPlistPath)) === targetVersion
  if (!signal?.aborted && (await matches()) && !signal?.aborted) {
    return true
  }

  return new Promise((resolveWait) => {
    let settled = false
    let checking = false
    let watcher: FSWatcher | null = null
    let poll: ReturnType<typeof setInterval> | null = null
    const finish = (ready: boolean): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timeout)
      if (poll) {
        clearInterval(poll)
      }
      watcher?.close()
      signal?.removeEventListener('abort', stop)
      resolveWait(ready)
    }
    const check = (): void => {
      if (checking || settled) {
        return
      }
      checking = true
      void matches()
        .then((ready) => {
          if (ready) {
            finish(true)
          }
        })
        .finally(() => {
          checking = false
        })
    }
    const stop = (): void => finish(false)
    const timeout = setTimeout(() => finish(false), timeoutMs)
    if (signal?.aborted) {
      finish(false)
      return
    }
    signal?.addEventListener('abort', stop, { once: true })
    poll = setInterval(check, 250)
    try {
      // ShipIt replaces the whole bundle; watch its stable parent.
      watcher = watch(dirname(appBundlePath), check)
      watcher.on('error', () => {
        watcher?.close()
        watcher = null
      })
    } catch {
      watcher = null
    }
    check()
  })
}

async function readMacBundleVersion(infoPlistPath: string): Promise<string | null> {
  try {
    const plist = await readFile(infoPlistPath, 'utf8')
    const match = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)
    return match?.[1]?.trim() || null
  } catch {
    return null
  }
}
