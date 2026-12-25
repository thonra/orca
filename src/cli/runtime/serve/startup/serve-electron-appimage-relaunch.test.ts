import { ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProcessSpec } from '@orca/process-host/process-spec'
import type * as ProcessHost from '@orca/process-host'
import { afterEach, expect, it, vi } from 'vitest'
import { serveWithElectron } from './serve-electron-launch'

const spawned = vi.hoisted((): { spec: ProcessSpec; child: ChildProcess }[] => [])
vi.mock('@orca/process-host', async (load) => ({
  ...(await load<typeof ProcessHost>()),
  spawnProcess: (spec: ProcessSpec) => {
    const child = new ChildProcess()
    child.kill = () => true
    spawned.push({ spec, child })
    return child
  }
}))

const profile = mkdtempSync(join(tmpdir(), 'orca-appimage-relaunch-'))

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(profile, { recursive: true, force: true })
})

// Without the claim the served Linux AppImage refuses every remote update (#64656).
it('tells the served app which AppImage its supervisor restarts from', async () => {
  // An outer server's claim must not leak into a launch that has none.
  vi.stubEnv('ORCA_SERVE_APPIMAGE_RELAUNCH', '/opt/outer.AppImage')
  const relaunchClaim = async (appImageRelaunchTarget: string | null) => {
    const serving = serveWithElectron('/opt/orca/orca', { appImageRelaunchTarget }, profile)
    await vi.waitFor(() => expect(spawned).toHaveLength(1))
    const { spec, child } = spawned.pop()!
    child.emit('exit', 0, null)
    child.emit('close', 0, null)
    await serving
    return spec.env?.ORCA_SERVE_APPIMAGE_RELAUNCH
  }
  expect(await relaunchClaim('/opt/Orca.AppImage')).toBe('/opt/Orca.AppImage')
  expect(await relaunchClaim(null)).toBe('')
})
