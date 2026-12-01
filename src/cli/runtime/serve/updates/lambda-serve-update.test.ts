import { ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProcessSpec } from '@orca/process-host/process-spec'
import type * as ProcessHost from '@orca/process-host'
import { expect, it, vi } from 'vitest'
import { serveOrcaApp } from '../../launch'
import {
  getServeUpdateHandoffPath,
  SERVE_UPDATE_HANDOFF_PATH_ENV
} from '../../../../shared/remote-runtime/serve-supervisor/serve-update-handoff'
import { LAMBDA_SERVE_UPDATE_ENV } from '../../../../shared/updater/fork-mac-release'
import { LAMBDA_RECIPE_OWNER_ENV } from '../startup/lambda-detached-serve'
import { SERVE_SUPERVISOR_APP_ROOT_ENV } from '../supervision/serve-supervisor-relocation'
import {
  requestSupervisedServeStop,
  resetSupervisedServeStop
} from '../supervision/serve-supervised-stop'
import { resumeInterruptedServeUpdate } from './serve-update-supervisor'
import { verifyInstalledLambda } from './mac-app-update-bundle'
import type * as SupervisedServe from '../supervision/serve-supervised-service'

const { spawned, service } = vi.hoisted(() => {
  const spawned: { spec: ProcessSpec; child: ChildProcess }[] = []
  const service: { stop: (() => void) | null } = { stop: null }
  return { spawned, service }
})
vi.mock('../supervision/serve-supervised-service', async (load) => {
  const actual = await load<typeof SupervisedServe>()
  return {
    ...actual,
    superviseServeService: (options: SupervisedServe.SupervisedServeOptions) =>
      actual.superviseServeService({
        ...options,
        readInstallEvidence: async () => ({ kind: 'clear' }),
        onStopSignal: (stop) => {
          service.stop = stop
          return () => {
            service.stop = null
          }
        }
      })
  }
})
vi.mock('@orca/process-host', async (load) => {
  const actual = await load<typeof ProcessHost>()
  return {
    ...actual,
    runProcess: (spec: ProcessSpec) =>
      spec.program === '/usr/bin/codesign' ? Promise.resolve({ code: 0 }) : actual.runProcess(spec),
    spawnProcess: (spec: ProcessSpec) => {
      const child = new ChildProcess()
      Object.defineProperty(child, 'pid', { value: 4000 + spawned.length })
      child.kill = () => true
      spawned.push({ spec, child })
      return child
    }
  }
})

it.runIf(process.platform === 'darwin' && process.arch === 'arm64').each([
  {
    mode: 'detached Lambda recipe',
    recipe: true,
    supervise: false,
    lambda: true,
    wrongReady: false
  },
  {
    mode: 'foreground Lambda serve',
    recipe: false,
    supervise: false,
    lambda: true,
    wrongReady: true
  },
  {
    mode: 'supervised Lambda serve',
    recipe: false,
    supervise: true,
    lambda: true,
    wrongReady: false
  },
  { mode: 'upstream serve', recipe: false, supervise: false, lambda: false, wrongReady: false }
])(
  'restarts $mode only after the installed target and its readiness agree',
  async ({ recipe, supervise, lambda, wrongReady }) => {
    const root = await mkdtemp(join(tmpdir(), 'lambda-serve-'))
    const profile = join(root, 'profile')
    const contents = join(root, 'Orca.app', 'Contents')
    const resources = join(contents, 'Resources')
    const executable = join(contents, 'MacOS', 'Orca')
    const teamId = 'AAAAAAAAAA'
    const fromTag = 'lambda-0.9.9-51f7e1121301'
    const targetTag = 'lambda-0.9.10-81a7b2c09012'
    const execPath = Object.getOwnPropertyDescriptor(process, 'execPath')
    Object.defineProperty(process, 'execPath', { value: executable, configurable: true })
    vi.stubEnv('ORCA_USER_DATA_PATH', profile)
    vi.stubEnv('ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT', undefined)
    vi.stubEnv('ELECTRON_RUN_AS_NODE', '1')
    vi.stubEnv('ORCA_APP_EXECUTABLE', undefined)
    vi.stubEnv('ORCA_SERVE_RUNTIME', 'electron')
    vi.stubEnv(SERVE_SUPERVISOR_APP_ROOT_ENV, join(resources, 'app.asar.unpacked'))
    vi.stubEnv(LAMBDA_RECIPE_OWNER_ENV, undefined)
    const args = { recipeJson: recipe, supervise, projectRoot: root, port: '4321' }
    const install = async (tag: string, upstreamVersion: string): Promise<void> => {
      await writeFile(
        join(contents, 'Info.plist'),
        `<key>CFBundleIdentifier</key><string>com.stablyai.orca</string><key>CFBundleShortVersionString</key><string>${upstreamVersion}</string>`
      )
      if (lambda) {
        await writeFile(join(resources, 'fork-mac-release'), `developer-id:${tag}:${teamId}\n`)
      }
    }
    try {
      await Promise.all([mkdir(resources, { recursive: true }), mkdir(profile)])
      await install(fromTag, '1.4.300')
      if (recipe) {
        const launching = serveOrcaApp(args)
        await Promise.all([
          expect(launching).rejects.toThrow('before printing valid recipe JSON'),
          (async () => {
            await vi.waitFor(() =>
              expect(spawned[0]?.spec.env?.[LAMBDA_RECIPE_OWNER_ENV]).toBe('starting')
            )
            expect(spawned[0].spec.detached).toBe(true)
            spawned[0].child.emit('close', 1, null)
          })()
        ])
        vi.stubEnv(LAMBDA_RECIPE_OWNER_ENV, 'ready')
      }
      const serving = serveOrcaApp(args)
      const originalIndex = recipe ? 1 : 0
      const handoff = getServeUpdateHandoffPath(profile)
      await vi.waitFor(() =>
        expect(spawned[originalIndex]?.spec.env?.[SERVE_UPDATE_HANDOFF_PATH_ENV]).toBe(handoff)
      )
      const original = spawned[originalIndex]
      expect(original.spec.env?.[LAMBDA_SERVE_UPDATE_ENV]).toBe(lambda ? '1' : undefined)
      expect(original.spec.stdio).toEqual(
        recipe
          ? ['ignore', 'ignore', 'inherit', 'ipc']
          : ['inherit', supervise && !process.stdout.isTTY ? 'pipe' : 'inherit', 'inherit', 'ipc']
      )
      expect(original.spec.args).toContain('4321')
      const request = {
        schemaVersion: 1,
        phase: 'install-requested',
        fromVersion: lambda ? '0.9.9' : '1.4.300',
        targetVersion: lambda ? '0.9.10' : '1.4.301',
        servingPid: original.child.pid!,
        ...(lambda ? { lambda: { fromTag, targetTag, teamId, ownerPid: process.pid } } : {})
      } as const
      await writeFile(handoff, JSON.stringify(request))
      original.child.emit('exit', 0, null)
      if (lambda) {
        expect(await verifyInstalledLambda(executable, { tag: targetTag, teamId })).toBe(false)
      }
      expect(spawned.at(-1)).toBe(original)
      await install(targetTag, '1.4.301')
      if (lambda) {
        expect(
          await verifyInstalledLambda(executable, { tag: targetTag, teamId: 'BBBBBBBBBB' })
        ).toBe(false)
      }
      await vi.waitFor(() =>
        expect(spawned[originalIndex + 1]?.spec.args).toEqual(original.spec.args)
      )
      const replacement = spawned[originalIndex + 1]
      expect(replacement.spec.cwd).toBe(profile)
      const ready = {
        type: 'orca:serve-ready',
        version: '1.4.301',
        runtimeId: 'replacement',
        ...(lambda
          ? { lambda: { tag: wrongReady ? 'lambda-0.9.10-111111111111' : targetTag, teamId } }
          : {})
      }
      replacement.child.emit('message', ready)
      replacement.child.emit('message', ready)
      service.stop?.()
      replacement.child.emit('exit', 0, null)
      expect(await serving).toBe(wrongReady ? 1 : 0)
      expect(spawned.at(-1)).toBe(replacement)
      if (wrongReady) {
        expect(JSON.parse(await readFile(handoff, 'utf8'))).toMatchObject({ phase: 'failed' })
      } else {
        await expect(readFile(handoff, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
      }
    } finally {
      service.stop?.()
      requestSupervisedServeStop()
      for (const { child } of spawned.splice(0)) {
        child.emit('exit', 1, null)
        child.emit('close', 1, null)
      }
      resetSupervisedServeStop()
      if (execPath) {
        Object.defineProperty(process, 'execPath', execPath)
      }
      vi.unstubAllEnvs()
      await rm(root, { recursive: true, force: true })
    }
  }
)

it('refuses to take a Lambda restart from a live owner', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'lambda-serve-owner-'))
  const handoffPath = getServeUpdateHandoffPath(profile)
  const handoff = {
    schemaVersion: 1,
    phase: 'install-requested',
    fromVersion: '0.9.9',
    targetVersion: '0.9.10',
    servingPid: 2147483647,
    lambda: {
      fromTag: 'lambda-0.9.9-51f7e1121301',
      targetTag: 'lambda-0.9.10-81a7b2c09012',
      teamId: 'AAAAAAAAAA',
      ownerPid: process.ppid
    }
  } as const
  try {
    await writeFile(handoffPath, JSON.stringify(handoff))
    const code = await resumeInterruptedServeUpdate({
      spec: { program: 'unused' },
      spawnChild: () => {
        throw new Error('A duplicate restart was attempted')
      },
      handoffPath,
      handoff
    })
    expect(code).toBe(3)
    expect(JSON.parse(await readFile(handoffPath, 'utf8'))).toEqual(handoff)
  } finally {
    await rm(profile, { recursive: true, force: true })
  }
})
