import { spawnProcess } from '@orca/process-host'
import type { ProcessSpec } from '@orca/process-host/process-spec'
import {
  SERVE_UPDATE_HANDOFF_PATH_ENV,
  getServeUpdateHandoffPath
} from '../../../../shared/remote-runtime/serve-supervisor/serve-update-handoff'
import { foregroundServeIsolatedProfileSwitches } from '../../../../shared/app-lifecycle/launch/electron-isolated-profile-switches'
import { headlessServeOzonePlatformSwitches } from '../../../../shared/app-lifecycle/launch/headless-serve-ozone-platform'
import { LAMBDA_SERVE_UPDATE_ENV } from '../../../../shared/updater/fork-mac-release'
import {
  serveOptionArgs,
  type ServeOrcaAppArgs
} from '../../../../shared/remote-runtime/serve-supervisor/orcad-serve-argv'
import { pinServeUserDataPath } from '../../profile/launch-user-data-path'
import {
  getExecutableAppArgs,
  resolveAppChildCwd,
  resolveAppRoot,
  appLaunchEnv
} from '../../orca-app-executable'
import { RuntimeClientError } from '../../connection/types'
import {
  getMacAppBundlePath,
  readLambdaMacBundleRelease,
  verifyInstalledLambda
} from '../updates/mac-app-update-bundle'
import {
  relocateThisServeSupervisor,
  SERVE_SUPERVISOR_APP_ROOT_ENV
} from '../supervision/serve-supervisor-relocation'
import { withServeAppImageRelaunch } from '../updates/serve-appimage-update'
import { readServeUpdateHandoffSync } from '../updates/serve-update-handoff-file'
import {
  resumeInterruptedServeUpdate,
  superviseForegroundServe
} from '../updates/serve-update-supervisor'
import { serveHandoffSpec } from '../supervision/serve-supervisor-policy'
import { restartThisServeSupervisorIfReplaced } from '../updates/serve-replaced-app-restart'
import { isSupervisedSpawnHeld } from '../supervision/serve-supervised-stop'
import { waitForRecipeJson } from './serve-recipe-json'
import { LAMBDA_RECIPE_OWNER_ENV, startLambdaRecipeOwner } from './lambda-detached-serve'
import { preflightElectronServe, recordElectronServeStartupAbort } from './serve-electron-preflight'
import { MacServeStartupAbortError } from './serve-signal-exit-diagnostic'
import {
  redactingSpawn,
  shouldRedactSupervisedStdout,
  type ServeSpawnChild
} from './serve-pairing-redaction'

const STARTUP_ABORT_MS = 30_000

export function serveWithElectron(
  executable: string,
  args: ServeOrcaAppArgs,
  userDataPath: string
): Promise<number> {
  const preflight = preflightElectronServe(args, userDataPath)
  if (preflight === null) {
    return spawnElectronServe(executable, args, userDataPath)
  }
  return Promise.resolve(preflight).then(
    (refusal) => refusal ?? spawnElectronServe(executable, args, userDataPath)
  )
}

async function spawnElectronServe(
  executable: string,
  args: ServeOrcaAppArgs,
  userDataPath: string
): Promise<number> {
  const pinned = pinServeUserDataPath(
    getExecutableAppArgs(executable),
    appLaunchEnv(),
    userDataPath
  )
  const childArgs = pinned.args
  childArgs.push('--serve', ...serveOptionArgs(args, '--serve-'))
  // Isolated profiles need keychain bypass to avoid blocking readiness on authorization (#25453).
  childArgs.push(...foregroundServeIsolatedProfileSwitches())
  childArgs.push(...headlessServeOzonePlatformSwitches(process.platform))
  const bundle = getMacAppBundlePath(executable)
  const lambda = await readLambdaMacBundleRelease(executable)
  const packagedOwner =
    lambda && executable === process.execPath && !process.env.ORCA_APP_EXECUTABLE
  const recipePhase = process.env[LAMBDA_RECIPE_OWNER_ENV]
  if (packagedOwner && args.recipeJson && !recipePhase) {
    return startLambdaRecipeOwner(
      executable,
      resolveAppRoot(),
      userDataPath,
      resolveAppChildCwd(userDataPath)
    )
  }
  if (packagedOwner && !args.supervise) {
    await relocateThisServeSupervisor(resolveAppRoot(), userDataPath)
  }
  const lambdaHandoff = Boolean(packagedOwner && process.env[SERVE_SUPERVISOR_APP_ROOT_ENV])
  const detached = args.recipeJson === true && !lambdaHandoff
  const handoffPath = bundle && !detached ? getServeUpdateHandoffPath(userDataPath) : null
  const childEnv = withServeAppImageRelaunch(pinned.env, args.appImageRelaunchTarget ?? null)
  delete childEnv[SERVE_UPDATE_HANDOFF_PATH_ENV]
  delete childEnv[LAMBDA_RECIPE_OWNER_ENV]
  delete childEnv[LAMBDA_SERVE_UPDATE_ENV]
  if (handoffPath) {
    childEnv[SERVE_UPDATE_HANDOFF_PATH_ENV] = handoffPath
    if (lambdaHandoff) {
      childEnv[LAMBDA_SERVE_UPDATE_ENV] = '1'
    }
  }
  const spec: ProcessSpec = {
    program: executable,
    args: childArgs,
    detached,
    cwd: resolveAppChildCwd(userDataPath),
    stdio: detached
      ? ['ignore', 'pipe', 'inherit']
      : handoffPath
        ? args.recipeJson
          ? ['ignore', recipePhase === 'ready' ? 'ignore' : 'pipe', 'inherit', 'ipc']
          : ['inherit', 'inherit', 'inherit', 'ipc']
        : 'inherit',
    env: childEnv
  }
  const spawnServer: ServeSpawnChild = shouldRedactSupervisedStdout(args.supervise === true)
    ? redactingSpawn(spawnProcess)
    : spawnProcess
  // Check before every spawn after stop/park gates; overrides are not replaced by app updates.
  const spawnServeChild: ServeSpawnChild = (childSpec) => {
    if (handoffPath && executable === process.execPath) {
      restartThisServeSupervisorIfReplaced(resolveAppRoot())
    }
    const ownedRecipe = args.recipeJson && !detached
    const child = spawnServer(
      ownedRecipe && process.env[LAMBDA_RECIPE_OWNER_ENV] === 'ready'
        ? { ...childSpec, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }
        : childSpec
    )
    if (ownedRecipe && process.env[LAMBDA_RECIPE_OWNER_ENV] !== 'ready') {
      void waitForRecipeJson(child, () => {
        process.env[LAMBDA_RECIPE_OWNER_ENV] = 'ready'
      }).catch((error: unknown) => process.stderr.write(`[serve] ${String(error)}\n`))
    }
    return child
  }
  const interruptedHandoff = handoffPath ? readServeUpdateHandoffSync(handoffPath) : null
  if (interruptedHandoff?.phase === 'failed' && interruptedHandoff.lambda) {
    const { fromTag, targetTag, teamId } = interruptedHandoff.lambda
    if (!(await verifyInstalledLambda(executable, { tag: fromTag, teamId }))) {
      if (
        !args.force ||
        !lambdaHandoff ||
        !(await verifyInstalledLambda(executable, { tag: targetTag, teamId }))
      ) {
        throw new RuntimeClientError(
          'runtime_serve_failed',
          `${interruptedHandoff.reason} Use the verified ${fromTag} bundle, or retry verified ${targetTag} with the installed orca serve --force command.`
        )
      }
      return resumeInterruptedServeUpdate({
        spec,
        spawnChild: spawnServeChild,
        handoffPath: handoffPath!,
        handoff: interruptedHandoff
      })
    }
  }
  if (interruptedHandoff?.phase === 'install-requested') {
    // Node mode avoids NSRunningApplication registration, retaining launchd ownership during ShipIt swaps.
    return resumeInterruptedServeUpdate({
      spec,
      spawnChild: spawnServeChild,
      handoffPath: handoffPath!,
      handoff: interruptedHandoff
    })
  }
  if (isSupervisedSpawnHeld()) {
    return 0
  }
  const child = spawnServeChild(
    interruptedHandoff?.phase === 'failed' ? serveHandoffSpec(spec, interruptedHandoff) : spec
  )
  const spawnedAt = Date.now()

  if (detached) {
    return waitForRecipeJson(child)
  }
  return superviseForegroundServe({
    spec,
    spawnChild: spawnServeChild,
    child,
    handoffPath,
    expectedHandoff: null
  }).catch((error: unknown) => {
    // Registration aborts happen before child JS runs; record only immediate startup failures.
    if (error instanceof MacServeStartupAbortError && Date.now() - spawnedAt < STARTUP_ABORT_MS) {
      recordElectronServeStartupAbort(userDataPath, error.message)
    }
    throw error
  })
}
