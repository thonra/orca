import { readFileSync } from 'node:fs'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { lock } from 'proper-lockfile'
import { isProcessAlive } from '../../../../shared/remote-runtime/serve-supervisor/serve-bundle-coordination'
import {
  parseServeUpdateHandoffState,
  type ServeUpdateHandoffState
} from '../../../../shared/remote-runtime/serve-supervisor/serve-update-handoff'
import type { InstallRequestedHandoff } from '../supervision/serve-supervisor-policy'

export async function readServeUpdateHandoff(
  handoffPath: string
): Promise<ServeUpdateHandoffState | null> {
  try {
    return parseServeUpdateHandoffState(JSON.parse(await readFile(handoffPath, 'utf8')))
  } catch {
    return null
  }
}

export function readServeUpdateHandoffSync(handoffPath: string): ServeUpdateHandoffState | null {
  try {
    return parseServeUpdateHandoffState(JSON.parse(readFileSync(handoffPath, 'utf8')))
  } catch {
    return null
  }
}

export async function claimInterruptedLambdaHandoff(
  handoffPath: string,
  phase: 'install-requested' | 'failed'
): Promise<InstallRequestedHandoff | null> {
  const release = await lock(handoffPath, { realpath: false }).catch(() => null)
  if (!release) {
    return null
  }
  try {
    const handoff = await readServeUpdateHandoff(handoffPath)
    if (
      handoff?.phase !== phase ||
      !handoff.lambda ||
      isProcessAlive(handoff.servingPid) ||
      (handoff.phase === 'failed' && handoff.lambda.ownerPid === process.pid) ||
      (handoff.lambda.ownerPid !== process.pid && isProcessAlive(handoff.lambda.ownerPid))
    ) {
      return null
    }
    if (handoff.phase === 'install-requested' && handoff.lambda.ownerPid === process.pid) {
      return handoff
    }
    const claimed: InstallRequestedHandoff = {
      schemaVersion: handoff.schemaVersion,
      phase: 'install-requested',
      fromVersion: handoff.fromVersion,
      targetVersion: handoff.targetVersion,
      servingPid: handoff.servingPid,
      lambda: { ...handoff.lambda, ownerPid: process.pid }
    }
    await writeServeUpdateHandoffState(handoffPath, claimed)
    return claimed
  } finally {
    await release()
  }
}

export async function completeServeUpdateHandoff(
  handoffPath: string,
  state: InstallRequestedHandoff,
  runtimeId: string
): Promise<void> {
  await writeServeUpdateHandoffState(handoffPath, {
    ...state,
    phase: 'completed',
    runtimeId
  })
  await unlink(handoffPath).catch(() => undefined)
}

export async function recordServeUpdateHandoffFailure(
  handoffPath: string,
  state: Extract<ServeUpdateHandoffState, { phase: 'install-requested' }>,
  reason: string
): Promise<void> {
  const failedState: ServeUpdateHandoffState = { ...state, phase: 'failed', reason }
  await writeServeUpdateHandoffState(handoffPath, failedState)
  process.stderr.write(`[serve] update handoff failed: ${reason}\n`)
}

async function writeServeUpdateHandoffState(
  handoffPath: string,
  state: ServeUpdateHandoffState
): Promise<void> {
  const temporaryPath = `${handoffPath}.${process.pid}.tmp`
  await writeFile(temporaryPath, JSON.stringify(state), { mode: 0o600 })
  await rename(temporaryPath, handoffPath)
}
