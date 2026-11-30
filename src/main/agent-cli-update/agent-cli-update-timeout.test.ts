import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import type * as ProcessHost from '@orca/process-host'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runAgentCliUpdater } from './agent-cli-updater-process'

const { observeSpawn } = vi.hoisted(() => ({
  observeSpawn: vi.fn<(child: ChildProcess) => void>()
}))

vi.mock('@orca/process-host', async (importOriginal) => {
  const actual = await importOriginal<typeof ProcessHost>()
  return {
    ...actual,
    spawnProcess: (...args: Parameters<typeof actual.spawnProcess>) => {
      const child = actual.spawnProcess(...args)
      observeSpawn(child)
      return child
    }
  }
})

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

let groupPid: number | undefined
afterEach(() => {
  vi.useRealTimers()
  observeSpawn.mockReset()
  const pid = groupPid
  groupPid = undefined
  if (pid) {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // The updater already reaped the group.
    }
  }
})

async function startUpdater(command: 'wait' | 'exit 0') {
  const spawned = Promise.withResolvers<{
    updater: ChildProcess
    exited: Promise<unknown[]>
    output: Promise<unknown[]>
  }>()
  observeSpawn.mockImplementationOnce((updater) => {
    groupPid = updater.pid
    spawned.resolve({
      updater,
      exited: once(updater, 'exit'),
      output: once(updater.stdout!, 'data')
    })
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const result = runAgentCliUpdater({
    program: '/bin/sh',
    args: ['-c', `sleep 100000 & printf '%s\\n' "$!"\n${command}`],
    cwd: tmpdir(),
    env: { PATH: process.env.PATH ?? '' }
  })
  const { updater, exited, output } = await spawned.promise
  const [chunk] = await output
  const descendantPid = Number(String(chunk).trim())
  expect(descendantPid).toBeGreaterThan(1)
  expect(alive(descendantPid)).toBe(true)
  return { result, updater, exited, descendantPid }
}

describe.skipIf(process.platform === 'win32')('runAgentCliUpdater', () => {
  it('stops a silent updater and its child', async () => {
    const { result, updater, descendantPid } = await startUpdater('wait')
    expect(updater.exitCode).toBeNull()
    // Output has arrived and reset the idle clock.
    await vi.advanceTimersByTimeAsync(4 * 60_000 - 1_000)
    expect((await result).stoppedBecause).toBe('Stopped after 3 minutes without any output.')
    expect(alive(updater.pid!)).toBe(false)
    expect(alive(descendantPid)).toBe(false)
  })

  it('stops a child holding output open after the updater exits', async () => {
    const { result, exited, descendantPid } = await startUpdater('exit 0')
    await expect(exited).resolves.toEqual([0, null])
    // The after-exit clock starts when the real process emits exit.
    await vi.advanceTimersByTimeAsync(29_000)
    expect((await result).stoppedBecause).toContain('left a process holding its output')
    expect(alive(descendantPid)).toBe(false)
  })
})
