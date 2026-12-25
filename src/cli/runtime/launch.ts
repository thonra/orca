import { serveWithElectron } from './serve/startup/serve-electron-launch'
import { LAMBDA_RECIPE_OWNER_ENV } from './serve/startup/lambda-detached-serve'
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { basename, resolve } from 'node:path'
import { pinLaunchUserDataPath, resolveLaunchUserDataPath } from './profile/launch-user-data-path'
import { getMacAppBundlePath } from './serve/updates/mac-app-update-bundle'
import { getPlatformUserDataPath } from './profile/metadata'
import { isSameUserDataPath } from '../../shared/remote-runtime/serve-supervisor/serve-user-data-path'

import { RuntimeClientError } from './connection/types'
import { BACKGROUND_OPEN_ARG } from '../../shared/app-lifecycle/launch/background-open-argv'
import {
  getExecutableAppArgs,
  resolveAppChildCwd,
  resolveAppRoot,
  resolveForegroundOrcaExecutable,
  appLaunchEnv
} from './orca-app-executable'
import {
  SERVE_RUNTIME_ELECTRON,
  SERVE_RUNTIME_ENV,
  type ServeRuntimeSelection
} from '../../shared/remote-runtime/serve-supervisor/orcad-local-serve-selection'
import {
  loadSupervisedOrcadUpdate,
  serveSelectedOrcadRuntime
} from './serve/startup/serve-orcad-launch'
import type { ServeOrcaAppArgs } from '../../shared/remote-runtime/serve-supervisor/orcad-serve-argv'

import { superviseServeService } from './serve/supervision/serve-supervised-service'
import { reexecThisServeUnderInitReaper } from './serve/startup/serve-pid1-init-reaper'
import { supervisedAppImageUpdate } from './serve/updates/serve-appimage-update'
import { relocateThisServeSupervisor } from './serve/supervision/serve-supervisor-relocation'
import { noteServeSupervisorStart } from './serve/updates/serve-replaced-app-restart'

import { openServeBundlePark } from '../../shared/remote-runtime/serve-supervisor/serve-bundle-park'

export function launchOrcaApp(): void {
  const overrideCommand = process.env.ORCA_OPEN_COMMAND
  if (typeof overrideCommand === 'string' && overrideCommand.trim().length > 0) {
    spawnDetached(overrideCommand, [], { shell: true })
    return
  }

  // Launch on the same profile whose metadata openOrca awaits.
  const userDataPath = resolveLaunchUserDataPath()
  const overrideExecutable = process.env.ORCA_APP_EXECUTABLE
  if (typeof overrideExecutable === 'string' && overrideExecutable.trim().length > 0) {
    // The app starts in another cwd, so pin a relative path here; bare names stay PATH lookups.
    const executable =
      basename(overrideExecutable) === overrideExecutable
        ? overrideExecutable
        : resolve(overrideExecutable)
    const pinned = pinLaunchUserDataPath(
      [...getExecutableAppArgs(executable), BACKGROUND_OPEN_ARG],
      appLaunchEnv(),
      userDataPath
    )
    spawnDetached(executable, pinned.args, {
      ...getExecutableSpawnOptions(executable),
      // Why: the app outlives the caller's terminal; a deleted worktree cwd breaks its codex/Node children.
      cwd: resolveAppChildCwd(userDataPath),
      env: pinned.env
    })
    return
  }

  if (process.env.ELECTRON_RUN_AS_NODE === '1') {
    if (process.platform === 'darwin') {
      const appBundlePath = getMacAppBundlePath(process.execPath)
      if (appBundlePath) {
        // Launch the macOS bundle through Launch Services to preserve its app lifecycle.
        spawnDetached('open', getMacOpenArgs(appBundlePath, userDataPath), {
          env: appLaunchEnv()
        })
        return
      }
    }

    const pinned = pinLaunchUserDataPath(
      [...getExecutableAppArgs(process.execPath), BACKGROUND_OPEN_ARG],
      appLaunchEnv(),
      userDataPath
    )
    spawnDetached(process.execPath, pinned.args, {
      cwd: resolveAppChildCwd(userDataPath),
      env: pinned.env
    })
    return
  }

  throw new RuntimeClientError(
    'runtime_open_failed',
    'Could not determine how to launch Orca. Start Orca manually and try again.'
  )
}

/** Nondefault profiles need a new instance: open drops env and only new instances receive --args. -g keeps the user's app in front. */
export function getMacOpenArgs(appBundlePath: string, userDataPath: string): string[] {
  if (isSameUserDataPath(userDataPath, getPlatformUserDataPath())) {
    return ['-g', appBundlePath, '--args', BACKGROUND_OPEN_ARG]
  }
  return [
    '-g',
    '-n',
    appBundlePath,
    '--args',
    `--user-data-dir=${userDataPath}`,
    BACKGROUND_OPEN_ARG
  ]
}

function spawnDetached(command: string, args: string[], options: SpawnOptions): void {
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    ...options
  })
  // Handle asynchronous spawn errors; openOrca reports startup failure via its timeout.
  child.once('error', () => {})
  child.unref()
}

export function serveOrcaApp(args: ServeOrcaAppArgs = {}): Promise<number> {
  // Install the PID 1 reaper before spawning so orphaned descendants are collected.
  reexecThisServeUnderInitReaper()
  noteServeSupervisorStart()
  const executable = resolveForegroundOrcaExecutable()
  // Runtime selection, orcad, and Electron must use the same profile.
  const userDataPath = resolveLaunchUserDataPath()
  if (args.supervise) {
    // Successful relocation replaces this process and never resolves.
    return relocateThisServeSupervisor(resolveAppRoot(), userDataPath).then(async () => {
      let attempt = 0
      const appRoot = resolveAppRoot()
      const nextAttemptArgs = (): ServeOrcaAppArgs => ({
        ...args,
        force: args.force === true && attempt++ === 0
      })
      const appImageUpdate = supervisedAppImageUpdate(executable, userDataPath, args.force === true)
      const orcadUpdate = await loadSupervisedOrcadUpdate({
        executable,
        appRoot,
        userDataPath,
        args,
        serve: (slot, onChild, appImageRelaunchTarget) =>
          serveOnce(
            executable,
            { ...nextAttemptArgs(), appImageRelaunchTarget },
            userDataPath,
            { onChild },
            slot ?? undefined
          )
      })
      return superviseServeService({
        userDataPath,
        executable,
        appRoot,
        force: args.force === true,
        park: openServeBundlePark({ executable }),
        appImageUpdate,
        orcadUpdate,
        // --force overrides the brake once; later attempts use its updated state.
        runOnce: (appImageRelaunchTarget) =>
          serveOnce(executable, { ...nextAttemptArgs(), appImageRelaunchTarget }, userDataPath)
      })
    })
  }
  return serveOnce(executable, args, userDataPath)
}

function serveOnce(
  executable: string,
  args: ServeOrcaAppArgs,
  userDataPath: string,
  ownedBy?: { onChild: (child: ChildProcess) => void },
  selectedSlot?: Extract<ServeRuntimeSelection, { kind: 'orcad' }>
): Promise<number> {
  if (
    !selectedSlot &&
    (process.env[SERVE_RUNTIME_ENV] === SERVE_RUNTIME_ELECTRON ||
      (args.recipeJson && process.env[LAMBDA_RECIPE_OWNER_ENV]))
  ) {
    return serveWithElectron(executable, args, userDataPath)
  }
  return serveSelectedOrcadRuntime({
    executable,
    appRoot: resolveAppRoot(),
    args,
    userDataPath,
    ownedBy,
    selectedSlot,
    serveElectron: () => serveWithElectron(executable, args, userDataPath)
  })
}

function getExecutableSpawnOptions(executable: string): Pick<SpawnOptions, 'shell'> {
  return process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(executable) ? { shell: true } : {}
}
