import type { UpdateInfo } from 'electron-updater'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { app, autoUpdater, powerMonitor } from 'electron'

import { PROTOCOL_VERSION } from '../../daemon/protocol/daemon-protocol-version'
import { UpdaterSetup } from '../lifecycle/updater-setup'
import { MAC_DEFERRED_STAGING_TIMEOUT_MS } from '../lifecycle/updater-state'
import { beginMacUpdateDownload, isMacInstallerReady } from './updater-mac-install'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.4.272' }),
    autoUpdater: new EventEmitter(),
    powerMonitor: new EventEmitter(),
    net: {
      fetch: (url: string) => fetchForkReleaseFixture(url),
      request: () => {
        const request = Object.assign(new EventEmitter(), {
          end: () => request.emit('response', { statusCode: 200 }),
          abort: () => {}
        })
        return request
      }
    }
  }
})
vi.mock('./shipit-leftover-recovery', () => ({
  prepareThisProcessShipItStaging: () => null,
  shipItRequestPath: () => ''
}))
vi.mock('./macos-shipit-scheduling', () => ({ configureMacShipItScheduling: () => {} }))
vi.mock('../lifecycle/electron-updater-proxy-session')
vi.mock('../electron-updater-loader', () => ({
  loadElectronAutoUpdater: () => jsUpdater,
  pinForkMacUpdate: (_updater: unknown, _tag: string, manifest: UpdateInfo) => {
    offeredVersion = manifest.version
  }
}))
vi.mock('../releases/updater-prerelease-feed', () => ({
  fetchNewerReleaseTagsWithReadiness: async () => ({ state: 'ready', tags: [`v${version}`] })
}))
vi.mock('../releases/updater-changelog', () => ({ fetchChangelog: async () => null }))

const version = '1.4.273'
const forkVersion = '0.9.10'
const forkTag = 'lambda-0.9.10-51f7e1121301'
const forkZip = `${forkTag}-macos-arm64.zip`
let offeredVersion = version
let requestedForkReleases = false

function fetchForkReleaseFixture(url: string): Response {
  if (url === 'https://api.github.com/repos/thonra/orca/releases?per_page=100&page=1') {
    requestedForkReleases = true
    return Response.json([
      {
        tag_name: forkTag,
        draft: false,
        prerelease: false,
        published_at: '1969-12-31T00:00:00Z',
        assets: [
          { name: 'latest-mac.yml', state: 'uploaded' },
          { name: forkZip, state: 'uploaded' }
        ]
      }
    ])
  }
  if (url === `https://github.com/thonra/orca/releases/download/${forkTag}/latest-mac.yml`) {
    const sha512 = Buffer.alloc(64).toString('base64')
    return Response.json({
      version: forkVersion,
      path: forkZip,
      sha512,
      vendor: { daemonProtocolVersion: PROTOCOL_VERSION },
      files: [{ url: forkZip, sha512, size: 1 }]
    })
  }
  throw new Error(`Unexpected updater request to ${url}`)
}

const jsUpdater = Object.assign(new EventEmitter(), {
  setFeedURL: () => {},
  checkForUpdates: async () => {
    jsUpdater.emit('checking-for-update')
    jsUpdater.emit('update-available', { version: offeredVersion })
  },
  downloadUpdate: async () => []
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  autoUpdater.removeAllListeners()
  app.removeAllListeners()
  powerMonitor.removeAllListeners()
  jsUpdater.removeAllListeners()
  offeredVersion = version
  requestedForkReleases = false
  beginMacUpdateDownload()
})

it.runIf(process.platform === 'darwin')(
  'leaves fork packages on manual desktop updates',
  async () => {
    vi.stubGlobal('ORCA_FORK_MAC_RELEASE', true)
    try {
      const updater = new UpdaterSetup()
      await updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })

      expect(updater.getRemoteServerUpdateSupport()).toEqual({
        installMode: 'interactive',
        automatic: false,
        reason: 'manual-service-update-required'
      })
      updater.checkForUpdates()
      expect(updater.getUpdateStatus()).toEqual({ state: 'not-available' })
      updater.checkForUpdatesFromMenu({ channel: 'stable', targetTag: `v${version}` })
      expect(updater.getUpdateStatus()).toEqual({ state: 'not-available', userInitiated: true })
      expect(await updater.listAvailableReleaseBuilds('stable')).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
  }
)

it.runIf(process.platform === 'darwin' && process.arch === 'arm64').each([
  ['Lambda with a verified restart owner', true, 'supervised-headless-serve', forkVersion],
  ['a signed fork in unsupported serve', true, 'unsupported-headless-serve', null],
  ['an interactive signed fork', true, 'interactive', forkVersion],
  ['upstream supervised serve', false, 'supervised-headless-serve', version]
] as const)(
  'applies a stable force-update policy to %s within its update scope',
  async (_label, fork, installMode, expectedVersion) => {
    vi.useFakeTimers({ now: 0 })
    const resources = await mkdtemp(join(tmpdir(), 'orca-fork-update-'))
    const originalResourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
    vi.stubGlobal('ORCA_FORK_MAC_RELEASE', fork)
    vi.stubGlobal('ORCA_FORK_MAC_UPDATE_VERSION', '0.9.9')
    Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true })
    try {
      await writeFile(
        join(resources, 'fork-mac-release'),
        'developer-id:lambda-0.9.9-51f7e1121301:AAAAAAAAAA\n'
      )
      const updater = new UpdaterSetup()
      await updater.setupAutoUpdater(null, {
        installMode,
        getLastUpdateCheckAt: Date.now,
        getAutomaticUpdates: () => false,
        getTeamUpdatePolicy: () => ({
          orgIds: ['team'],
          updateChannel: 'stable',
          forceUpdates: true
        })
      })
      await vi.advanceTimersByTimeAsync(0)

      if (expectedVersion) {
        expect(updater.getUpdateStatus()).toMatchObject({
          state: 'downloading',
          version: expectedVersion,
          requiredByTeam: true
        })
        expect(requestedForkReleases).toBe(fork)
      } else {
        expect(updater.getUpdateStatus()).toEqual({ state: 'idle' })
        expect(powerMonitor.eventNames()).not.toContain('resume')
        expect(updater.getRemoteServerUpdateSupport()).toEqual({
          installMode,
          automatic: false,
          reason: 'manual-service-update-required'
        })
        updater.checkForUpdates()
        await vi.advanceTimersByTimeAsync(0)
        expect(updater.getUpdateStatus()).toEqual({ state: 'not-available' })
        expect(requestedForkReleases).toBe(false)
      }
    } finally {
      vi.unstubAllGlobals()
      if (originalResourcesPath) {
        Object.defineProperty(process, 'resourcesPath', originalResourcesPath)
      } else {
        Reflect.deleteProperty(process, 'resourcesPath')
      }
      await rm(resources, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin' && process.arch === 'arm64').each([
  [
    null,
    'serveRestartEndpointUnavailable',
    'Could not retain the live server endpoint for the Lambda restart. Orca remains running.'
  ],
  [
    'ws://127.0.0.1:4321',
    'serveRestartPrepareFailed',
    'Could not prepare the supervised server restart. Orca remains running.'
  ]
])(
  'tells the user why a Lambda restart could not be prepared when its endpoint is %s',
  async (endpoint, messageCode, message) => {
    vi.useFakeTimers({ now: 0 })
    const resources = await mkdtemp(join(tmpdir(), 'orca-fork-update-'))
    const originalResourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
    vi.stubGlobal('ORCA_FORK_MAC_RELEASE', true)
    vi.stubGlobal('ORCA_FORK_MAC_UPDATE_VERSION', '0.9.9')
    Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true })
    try {
      await writeFile(
        join(resources, 'fork-mac-release'),
        'developer-id:lambda-0.9.9-51f7e1121301:AAAAAAAAAA\n'
      )
      const updater = new UpdaterSetup()
      await updater.setupAutoUpdater(null, {
        installMode: 'supervised-headless-serve',
        getLastUpdateCheckAt: Date.now,
        getServeEndpoint: () => endpoint
      })
      updater.checkForUpdatesFromMenu()
      await vi.waitFor(() =>
        expect(updater.getUpdateStatus()).toMatchObject({ version: forkVersion })
      )
      updater.downloadUpdate()
      jsUpdater.emit('update-downloaded', { version: forkVersion })
      expect(updater.quitAndInstall('manual')).toEqual({ accepted: true })
      await vi.waitFor(() =>
        expect(updater.getUpdateStatus()).toMatchObject({
          state: 'error',
          message,
          messageCode
        })
      )
    } finally {
      vi.unstubAllGlobals()
      if (originalResourcesPath) {
        Object.defineProperty(process, 'resourcesPath', originalResourcesPath)
      } else {
        Reflect.deleteProperty(process, 'resourcesPath')
      }
      await rm(resources, { recursive: true, force: true })
    }
  }
)

it.runIf(process.platform === 'darwin')(
  'keeps a timed-out attempt as the only owner of native staging',
  async () => {
    // Keep the unrelated nudge fetch inside its startup cooldown.
    vi.useFakeTimers({ now: 0 })
    const updater = new UpdaterSetup()
    await updater.setupAutoUpdater(null, { getLastUpdateCheckAt: () => Date.now() })

    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)
    updater.downloadUpdate()
    jsUpdater.emit('update-downloaded', { version })
    vi.advanceTimersByTime(MAC_DEFERRED_STAGING_TIMEOUT_MS)
    expect(updater.getUpdateStatus()).toMatchObject({ state: 'error', version, retryable: false })

    updater.downloadUpdate()
    expect(updater.getUpdateStatus().state).toBe('error')
    expect(isMacInstallerReady(version)).toBe(false)

    autoUpdater.emit('update-downloaded')
    expect(updater.getUpdateStatus()).toMatchObject({
      state: 'downloaded',
      version,
      installOnQuit: true
    })

    updater.checkForUpdatesFromMenu()
    await vi.advanceTimersByTimeAsync(0)
    updater.downloadUpdate()
    autoUpdater.emit('update-downloaded')
    expect(updater.getUpdateStatus()).toEqual({ state: 'downloading', version, percent: 0 })

    jsUpdater.emit('update-downloaded', { version })
    autoUpdater.emit('update-downloaded')
    expect(updater.getUpdateStatus()).toMatchObject({
      state: 'downloaded',
      version,
      installOnQuit: true
    })
  }
)
