import { ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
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

const { spawned, service, fixtures } = vi.hoisted(() => {
  const spawned: { spec: ProcessSpec; child: ChildProcess }[] = []
  const service: { stop: (() => void) | null } = { stop: null }
  const fixtures: { selectedRuntime: string | null; codesign: () => number } = {
    selectedRuntime: null,
    codesign: () => 0
  }
  return { spawned, service, fixtures }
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
    runProcess: (spec: ProcessSpec) => {
      if (spec.program === '/usr/bin/codesign') {
        return Promise.resolve({ code: fixtures.codesign() })
      }
      if (spec.args?.[0]?.endsWith('/orcad-local-serve-selection-entry.js')) {
        return Promise.resolve({ code: 0, stdout: fixtures.selectedRuntime ?? '' })
      }
      return actual.runProcess(spec)
    },
    spawnProcess: (spec: ProcessSpec) => {
      const child = new ChildProcess()
      Object.defineProperty(child, 'pid', { value: 2147400000 + spawned.length })
      if (Array.isArray(spec.stdio) && spec.stdio[1] === 'pipe') {
        Object.defineProperty(child, 'stdout', { value: new PassThrough() })
      }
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
    mode: 'detached Lambda recipe with mismatched listener readiness',
    recipe: true,
    supervise: false,
    lambda: true,
    wrongReady: false,
    wrongEndpoint: true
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
  { mode: 'upstream serve', recipe: false, supervise: false, lambda: false, wrongReady: false },
  {
    mode: 'Lambda serve stopped during signature verification',
    recipe: false,
    supervise: false,
    lambda: true,
    wrongReady: false,
    stopOnSignature: true
  }
])(
  'restarts $mode only after the installed target and its readiness agree',
  async ({ recipe, supervise, lambda, wrongReady, wrongEndpoint, stopOnSignature }) => {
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
    const args = { recipeJson: recipe, supervise, projectRoot: root, port: recipe ? '0' : '4321' }
    const endpoint = 'ws://127.0.0.1:4321'
    const install = async (tag: string, upstreamVersion: string, team = teamId): Promise<void> => {
      await writeFile(
        join(contents, 'Info.plist'),
        `<key>CFBundleIdentifier</key><string>com.stablyai.orca</string><key>CFBundleShortVersionString</key><string>${upstreamVersion}</string>`
      )
      if (lambda) {
        await writeFile(join(resources, 'fork-mac-release'), `developer-id:${tag}:${team}\n`)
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
      expect(original.spec.args).toContain(args.port)
      const request = {
        schemaVersion: 1,
        phase: 'install-requested',
        fromVersion: lambda ? '0.9.9' : '1.4.300',
        targetVersion: lambda ? '0.9.10' : '1.4.301',
        servingPid: original.child.pid!,
        ...(lambda
          ? { lambda: { fromTag, targetTag, teamId, ownerPid: process.pid, endpoint } }
          : {})
      } as const
      await writeFile(handoff, JSON.stringify(request))
      original.child.emit('exit', 0, null)
      if (lambda) {
        expect(await verifyInstalledLambda(executable, { tag: targetTag, teamId })).toBe(false)
      }
      expect(spawned.at(-1)).toBe(original)
      const stopDuringFinalSignature = (): void => {
        let checks = 0
        fixtures.codesign = () => {
          if (++checks === 2) {
            requestSupervisedServeStop()
          }
          return 0
        }
      }
      if (stopOnSignature) {
        stopDuringFinalSignature()
      }
      await install(targetTag, '1.4.301')
      if (lambda) {
        expect(
          await verifyInstalledLambda(executable, { tag: targetTag, teamId: 'BBBBBBBBBB' })
        ).toBe(false)
      }
      if (stopOnSignature) {
        const outcome = await Promise.race([
          serving,
          vi.waitFor(() => expect(spawned[originalIndex + 1]).toBeDefined()).then(() => -1)
        ])
        expect(outcome).toBe(0)
        expect(spawned.at(-1)).toBe(original)
        resetSupervisedServeStop()
        stopDuringFinalSignature()
        const resumed = serveOrcaApp(args)
        const resumedOutcome = await Promise.race([
          resumed,
          vi.waitFor(() => expect(spawned[originalIndex + 1]).toBeDefined()).then(() => -1)
        ])
        expect(resumedOutcome).toBe(0)
        expect(spawned.at(-1)).toBe(original)
        expect(JSON.parse(await readFile(handoff, 'utf8'))).toMatchObject({
          phase: 'install-requested'
        })
        return
      }
      await vi.waitFor(() => expect(spawned[originalIndex + 1]).toBeDefined())
      const replacement = spawned[originalIndex + 1]
      expect(replacement.spec.cwd).toBe(profile)
      const replacementArgs = original.spec.args?.map((arg, index, argv) =>
        recipe && argv[index - 1] === '--serve-port' ? '4321' : arg
      )
      expect(replacement.spec.args).toEqual(replacementArgs)
      const requestedPort = replacement.spec.args?.at(
        (replacement.spec.args.indexOf('--serve-port') ?? -1) + 1
      )
      const replacementPort = wrongEndpoint || requestedPort === '0' ? '5432' : requestedPort
      const ready = {
        type: 'orca:serve-ready',
        version: '1.4.301',
        runtimeId: 'replacement',
        ...(lambda
          ? {
              lambda: {
                tag: wrongReady ? 'lambda-0.9.10-111111111111' : targetTag,
                teamId,
                endpoint: `ws://127.0.0.1:${replacementPort}`
              }
            }
          : {})
      }
      replacement.child.emit('message', ready)
      replacement.child.emit('message', ready)
      service.stop?.()
      replacement.child.emit('exit', 0, null)
      expect(await serving).toBe(wrongReady || wrongEndpoint ? 1 : 0)
      expect(spawned.at(-1)).toBe(replacement)
      if (wrongReady) {
        const failure = JSON.parse(await readFile(handoff, 'utf8'))
        expect(failure).toMatchObject({ phase: 'failed' })
        await expect(serveOrcaApp({ ...args, force: true })).resolves.toBe(3)
        // The next CLI invocation owns a different PID after the previous owner exits.
        await writeFile(
          handoff,
          JSON.stringify({ ...failure, lambda: { ...failure.lambda, ownerPid: 2147483647 } })
        )
        await install(targetTag, '1.4.301', 'BBBBBBBBBB')
        await expect(serveOrcaApp({ ...args, force: true })).rejects.toThrow()
        expect(spawned.at(-1)).toBe(replacement)
        await install(targetTag, '1.4.301')
        fixtures.codesign = () => 1
        await expect(serveOrcaApp({ ...args, force: true })).rejects.toThrow()
        fixtures.codesign = () => 0
        await expect(serveOrcaApp(args)).rejects.toThrow()
        await install(fromTag, '1.4.300')
        const fallback = serveOrcaApp(args)
        await vi.waitFor(() => expect(spawned[originalIndex + 2]).toBeDefined())
        const fallbackChild = spawned[originalIndex + 2]
        expect(fallbackChild.spec.args).toEqual(original.spec.args)
        fallbackChild.child.emit('exit', 0, null)
        expect(await fallback).toBe(0)
        expect(JSON.parse(await readFile(handoff, 'utf8'))).toMatchObject({ phase: 'failed' })
        await install(targetTag, '1.4.301')
        const recovered = serveOrcaApp({ ...args, force: true })
        // Observe an early rejection as well as a successful spawn without leaking a promise.
        const recovery = await Promise.race([
          recovered,
          vi.waitFor(() => expect(spawned[originalIndex + 3]).toBeDefined()).then(() => 'spawned')
        ])
        expect(recovery).toBe('spawned')
        const recoveredChild = spawned[originalIndex + 3]
        expect(recoveredChild.spec.args).toEqual(replacement.spec.args)
        expect(recoveredChild.spec.cwd).toBe(profile)
        recoveredChild.child.emit('message', {
          ...ready,
          lambda: { tag: targetTag, teamId, endpoint }
        })
        recoveredChild.child.emit('exit', 0, null)
        expect(await recovered).toBe(0)
        await expect(readFile(handoff, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
      } else if (wrongEndpoint) {
        expect(JSON.parse(await readFile(handoff, 'utf8'))).toMatchObject({
          phase: 'failed',
          reason: expect.stringContaining(endpoint)
        })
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
      fixtures.codesign = () => 0
      await rm(root, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin' && process.arch === 'arm64').each([
  { runtime: undefined, selected: 'orcad' },
  { runtime: 'orcad', selected: 'orcad' },
  { runtime: undefined, selected: 'electron' }
])(
  'honors $selected selection for a detached recipe (override $runtime)',
  async ({ runtime, selected }) => {
    const root = await mkdtemp(join(tmpdir(), 'lambda-recipe-selection-'))
    const resources = join(root, 'Orca.app', 'Contents', 'Resources')
    const executable = join(resources, '..', 'MacOS', 'Orca')
    const profile = join(root, 'profile')
    const node = join(root, 'node')
    const execPath = Object.getOwnPropertyDescriptor(process, 'execPath')
    Object.defineProperty(process, 'execPath', { value: executable, configurable: true })
    vi.stubEnv('ORCA_USER_DATA_PATH', profile)
    vi.stubEnv('ORCA_APP_EXECUTABLE', undefined)
    vi.stubEnv('ELECTRON_RUN_AS_NODE', '1')
    vi.stubEnv('ORCA_SERVE_RUNTIME', runtime)
    vi.stubEnv(LAMBDA_RECIPE_OWNER_ENV, undefined)
    vi.stubEnv(SERVE_SUPERVISOR_APP_ROOT_ENV, join(resources, 'app.asar.unpacked'))
    fixtures.selectedRuntime = `ORCA_SERVE_RUNTIME ${JSON.stringify(
      selected === 'orcad'
        ? { kind: 'orcad', runtime: node, entry: join(root, 'orcad.js'), version: '1.4.300' }
        : { kind: 'electron', reason: 'fixture runtime selection' }
    )}`
    try {
      await mkdir(resources, { recursive: true })
      await writeFile(
        join(resources, 'fork-mac-release'),
        'developer-id:lambda-0.9.9-51f7e1121301:AAAAAAAAAA\n'
      )
      await writeFile(
        join(resources, '..', 'Info.plist'),
        '<key>CFBundleIdentifier</key><string>com.stablyai.orca</string>'
      )
      const serving = serveOrcaApp({ recipeJson: true, projectRoot: root })
      await Promise.all([
        expect(serving).resolves.toBe(0),
        (async () => {
          await vi.waitFor(() => expect(spawned[0]).toBeDefined())
          const { spec, child } = spawned[0]
          const code = Buffer.from(
            JSON.stringify({
              v: 2,
              endpoint: 'ws://127.0.0.1:4321',
              deviceToken: 'fixture',
              publicKeyB64: 'fixture'
            })
          ).toString('base64url')
          try {
            expect(spec.program).toBe(selected === 'orcad' ? node : executable)
            expect(spec.detached).toBe(true)
            expect(spec.env?.[LAMBDA_RECIPE_OWNER_ENV]).toBe(
              selected === 'orcad' ? undefined : 'starting'
            )
          } finally {
            child.stdout?.emit(
              'data',
              `${JSON.stringify({
                schemaVersion: 1,
                pairingCode: `orca://pair?code=${code}`,
                projectRoot: root
              })}\n`
            )
          }
        })()
      ])
      expect(spawned).toHaveLength(1)
    } finally {
      for (const { child } of spawned.splice(0)) {
        child.emit('close', 1, null)
      }
      if (execPath) {
        Object.defineProperty(process, 'execPath', execPath)
      }
      vi.unstubAllEnvs()
      fixtures.selectedRuntime = null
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
