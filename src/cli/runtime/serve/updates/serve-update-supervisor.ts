import {
  claimInterruptedLambdaHandoff,
  completeServeUpdateHandoff,
  readServeUpdateHandoff,
  recordServeUpdateHandoffFailure
} from './serve-update-handoff-file'
import type { ChildProcess } from 'node:child_process'
import type { ProcessSpec } from '@orca/process-host/process-spec'
import { SINGLE_INSTANCE_ALREADY_RUNNING_EXIT_CODE } from '../../../../shared/app-lifecycle/launch/single-instance-exit-code'
import { parseServeSupervisorMessage } from '../../../../shared/remote-runtime/serve-supervisor/serve-update-handoff'
import {
  QUIT_RENDERER_ACK_TIMEOUT_MS,
  WILL_QUIT_TEARDOWN_DEADLINE_MS
} from '../../../../shared/app-lifecycle/shutdown/quit-teardown-deadline'
import { serveSignalExitError } from '../startup/serve-signal-exit-diagnostic'
import { verifyInstalledLambda, waitForMacBundleVersion } from './mac-app-update-bundle'
import {
  mayRespawn,
  supervisedStopSignal,
  trackServeChild,
  untrackServeChild
} from '../supervision/serve-supervised-stop'
import {
  decideAfterServeChildExit,
  type InstallRequestedHandoff,
  type ServeReadiness
} from '../supervision/serve-supervisor-policy'

export const SERVE_REPLACEMENT_READY_TIMEOUT_MS = 60_000
export const SERVE_CHILD_FORCE_KILL_SCHEDULING_MARGIN_MS = 5_000
export const SERVE_CHILD_FORCE_KILL_GRACE_MS =
  QUIT_RENDERER_ACK_TIMEOUT_MS +
  WILL_QUIT_TEARDOWN_DEADLINE_MS +
  SERVE_CHILD_FORCE_KILL_SCHEDULING_MARGIN_MS

type ServeSupervisorArgs = {
  /** Respawned on update; `program` is also the bundle whose installed version a handoff awaits. */
  spec: ProcessSpec
  spawnChild: (spec: ProcessSpec) => ChildProcess
  handoffPath: string | null
}

export async function resumeInterruptedServeUpdate(
  args: ServeSupervisorArgs & { handoffPath: string; handoff: InstallRequestedHandoff }
): Promise<number> {
  const handoff = args.handoff.lambda
    ? await claimInterruptedLambdaHandoff(args.handoffPath)
    : args.handoff
  if (!handoff) {
    process.stderr.write('[serve] Another Orca process owns the pending Lambda restart.\n')
    return SINGLE_INSTANCE_ALREADY_RUNNING_EXIT_CODE
  }
  const expectedHandoff = await awaitInstalledHandoff(args.spec.program, args.handoffPath, handoff)
  if (!(await mayRespawn())) {
    return 0
  }
  if (!(await mayStartAfterUpdate(args.spec.program, handoff, expectedHandoff))) {
    return 1
  }
  const child = args.spawnChild(args.spec)
  return superviseForegroundServe({ ...args, child, expectedHandoff })
}

async function awaitInstalledHandoff(
  executable: string,
  handoffPath: string,
  handoff: InstallRequestedHandoff
): Promise<InstallRequestedHandoff | null> {
  const stop = supervisedStopSignal()
  const lambda = handoff.lambda
  if (
    await waitForMacBundleVersion(
      executable,
      handoff.targetVersion,
      undefined,
      stop,
      lambda && { tag: lambda.targetTag, teamId: lambda.teamId }
    )
  ) {
    return handoff
  }
  if (stop.aborted) {
    // A stop is not a failed update: the next start resumes this handoff.
    return null
  }
  await recordServeUpdateHandoffFailure(
    handoffPath,
    handoff,
    `Timed out waiting for Orca ${handoff.targetVersion} to be installed.`
  )
  return null
}

async function mayStartAfterUpdate(
  executable: string,
  handoff: InstallRequestedHandoff,
  expected: InstallRequestedHandoff | null
): Promise<boolean> {
  if (!handoff.lambda) {
    return true
  }
  const { fromTag, targetTag, teamId } = handoff.lambda
  return verifyInstalledLambda(executable, { tag: expected ? targetTag : fromTag, teamId })
}

export async function superviseForegroundServe(
  args: ServeSupervisorArgs & {
    child: ChildProcess
    expectedHandoff: InstallRequestedHandoff | null
  }
): Promise<number> {
  let child = args.child
  let expectedHandoff = args.expectedHandoff

  while (true) {
    const result = await waitForForegroundChild(
      child,
      args.handoffPath && expectedHandoff
        ? { handoffPath: args.handoffPath, handoff: expectedHandoff }
        : null
    )
    const decision = decideAfterServeChildExit({
      exit: { ...result, childPid: child.pid },
      expectedHandoff,
      handoff:
        result.readiness === 'failed' || (expectedHandoff && result.readiness !== 'verified')
          ? null
          : args.handoffPath
            ? await readServeUpdateHandoff(args.handoffPath)
            : null,
      hasHandoffPath: args.handoffPath !== null
    })
    switch (decision.kind) {
      case 'exit':
        return decision.code
      case 'fail-replacement':
        if (args.handoffPath) {
          await recordServeUpdateHandoffFailure(args.handoffPath, decision.handoff, decision.reason)
        }
        return 1
      case 'signal-exit':
        throw serveSignalExitError(decision.signal)
      case 'await-install':
        if (!args.handoffPath) {
          return 1
        }
        expectedHandoff = await awaitInstalledHandoff(
          args.spec.program,
          args.handoffPath,
          decision.handoff
        )
        if (!(await mayRespawn())) {
          return 0
        }
        if (!(await mayStartAfterUpdate(args.spec.program, decision.handoff, expectedHandoff))) {
          return 1
        }
        child = args.spawnChild(args.spec)
    }
  }
}

function waitForForegroundChild(
  child: ChildProcess,
  expected: { handoffPath: string; handoff: InstallRequestedHandoff } | null
): Promise<{
  code: number | null
  signal: NodeJS.Signals | null
  readiness: ServeReadiness
  signalWasForwarded: boolean
}> {
  return new Promise((resolveWait, reject) => {
    const forwardsHangup = process.platform === 'linux'
    const forwardedSignals = new Set<NodeJS.Signals>()
    let forceKillTimer: ReturnType<typeof setTimeout> | null = null
    let readyTimer: ReturnType<typeof setTimeout> | null = null
    let readiness: ServeReadiness = expected ? 'pending' : 'not-expected'
    let stateWrite = Promise.resolve()
    let childSettled = false
    const terminateChild = (): void => {
      if (childSettled) {
        return
      }
      child.kill('SIGTERM')
      forceKillTimer ??= setTimeout(() => child.kill('SIGKILL'), SERVE_CHILD_FORCE_KILL_GRACE_MS)
    }
    const recordReplacementFailure = (reason: string): boolean => {
      if (!expected || readiness !== 'pending') {
        return false
      }
      readiness = 'failed'
      if (readyTimer) {
        clearTimeout(readyTimer)
        readyTimer = null
      }
      stateWrite = recordServeUpdateHandoffFailure(
        expected.handoffPath,
        expected.handoff,
        reason
      ).catch((error) => {
        process.stderr.write(`[serve] could not record update handoff failure: ${String(error)}\n`)
      })
      return true
    }
    const rejectReplacement = (reason: string): void => {
      if (!recordReplacementFailure(reason)) {
        return
      }
      terminateChild()
    }
    const forwardSignal = (signal: NodeJS.Signals): void => {
      // A Windows console delivers Ctrl-C to parent and child; child.kill would terminate the child mid-teardown.
      if (process.platform !== 'win32') {
        forwardedSignals.add(signal)
        child.kill(signal)
      }
      forceKillTimer ??= setTimeout(() => child.kill('SIGKILL'), SERVE_CHILD_FORCE_KILL_GRACE_MS)
    }
    const tracked = { pid: child.pid ?? null, stop: () => forwardSignal('SIGTERM') }
    const handleMessage = (value: unknown): void => {
      const message = parseServeSupervisorMessage(value)
      if (!message || !expected || readiness !== 'pending') {
        return
      }
      const lambda = expected.handoff.lambda
      const matches = lambda
        ? message.lambda?.tag === lambda.targetTag && message.lambda.teamId === lambda.teamId
        : message.lambda === undefined && message.version === expected.handoff.targetVersion
      if (!matches) {
        rejectReplacement(
          lambda
            ? `Replacement reported ${message.lambda?.tag ?? message.version}; expected ${lambda.targetTag} and its signing identity.`
            : `Replacement reported version ${message.version}; expected ${expected.handoff.targetVersion}.`
        )
        return
      }
      readiness = 'verified'
      if (readyTimer) {
        clearTimeout(readyTimer)
        readyTimer = null
      }
      stateWrite = completeServeUpdateHandoff(
        expected.handoffPath,
        expected.handoff,
        message.runtimeId
      ).catch((error) => {
        readiness = 'failed'
        process.stderr.write(`[serve] could not complete update handoff: ${String(error)}\n`)
        terminateChild()
      })
    }
    const cleanup = (): void => {
      untrackServeChild(tracked)
      process.off('SIGINT', forwardSignal)
      process.off('SIGTERM', forwardSignal)
      if (forwardsHangup) {
        process.off('SIGHUP', forwardSignal)
      }
      if (typeof child.off === 'function') {
        child.off('message', handleMessage)
      }
      if (forceKillTimer) {
        clearTimeout(forceKillTimer)
      }
      if (readyTimer) {
        clearTimeout(readyTimer)
      }
    }
    process.on('SIGINT', forwardSignal)
    process.on('SIGTERM', forwardSignal)
    if (forwardsHangup) {
      process.on('SIGHUP', forwardSignal)
    }
    if (typeof child.on === 'function') {
      child.on('message', handleMessage)
    }
    trackServeChild(tracked)
    if (expected) {
      readyTimer = setTimeout(() => {
        rejectReplacement(
          `Replacement did not report serving version ${expected.handoff.targetVersion} within ${SERVE_REPLACEMENT_READY_TIMEOUT_MS}ms.`
        )
      }, SERVE_REPLACEMENT_READY_TIMEOUT_MS)
    }
    const handleExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      childSettled = true
      cleanup()
      const signalWasForwarded = signal !== null && forwardedSignals.has(signal)
      void stateWrite.then(() => resolveWait({ code, signal, readiness, signalWasForwarded }))
    }
    child.once('error', (error) => {
      childSettled = true
      recordReplacementFailure(`Could not start the replacement process: ${String(error)}`)
      cleanup()
      child.off('exit', handleExit)
      // Persist failure before rejection: launchd may immediately restart this parent.
      void stateWrite.then(() => reject(error))
    })
    child.once('exit', handleExit)
  })
}
