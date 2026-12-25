// The team's cookie rules at the door every CLI, phone and desktop call comes through.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createDefaultLocalOrcaProfile } from '../../../shared/orca-profiles/orca-profiles'
import {
  initializeActiveTeamProfile,
  observeActiveTeamSession
} from '../../orca-profiles/cloud-auth/active-team-capabilities'
import { BrowserError } from '../../browser/browser-error'
import { OrcaRuntimeService } from '../orca-runtime'
import type { RpcCallerIdentity } from './callers/rpc-caller-identity'
import { RpcDispatcher } from './dispatcher'
import { BROWSER_EXTRA_METHODS } from './methods/browser/browser-extras'
import { BROWSER_PROFILE_METHODS } from './methods/browser/browser-profile-rpc-methods'

const ROOT = '/orca-team-browser-cookie-policy-test'
const AGENT: RpcCallerIdentity = { kind: 'local-cli' }
const REMOTE_AGENT: RpcCallerIdentity = { kind: 'paired-device', deviceId: 'cli', agent: true }
const PERSON: RpcCallerIdentity = { kind: 'desktop' }

const COOKIE_CALLS = [
  ['browser.cookie.get', {}],
  ['browser.cookie.set', { name: 'session', value: 'fixture' }],
  ['browser.cookie.delete', { name: 'session' }]
] as const
const IMPORT_CALLS = [
  ['browser.profileImportFromBrowser', { profileId: 'default', browserFamily: 'chrome' }],
  [
    'browser.profileImportSitesFromBrowser',
    { profileId: 'default', browserFamily: 'chrome', sites: ['example.com'] }
  ],
  ['browser.profileListSourceSites', { browserFamily: 'chrome' }],
  ['browser.profileCookieRefreshSource', { profileId: 'default' }],
  ['browser.profileRefreshCookies', { profileId: 'default' }]
] as const

let settings: { agentBrowserUseEnabled: boolean }
let dispatcher: RpcDispatcher
let reached: string[]

function joinTeam(flags: Record<string, boolean>): void {
  const cloud = {
    userId: 'user_1',
    cloudProfileId: 'cloud_1',
    email: 'member@example.test',
    linkedAt: 1,
    activeOrgId: 'org_1'
  }
  initializeActiveTeamProfile(ROOT, { ...createDefaultLocalOrcaProfile(1), cloud })({
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: 2,
    identity: cloud,
    capabilities: {
      flags: { team_settings: true, ...flags },
      teamPolicy: { orgIds: ['org_1'] },
      refreshedAt: 1
    }
  })
}

async function call(method: string, params: unknown, caller: RpcCallerIdentity): Promise<string> {
  const reply = await dispatcher.dispatch(
    { id: 'fixture', authToken: '', method, params },
    { caller }
  )
  return reply.ok ? 'ok' : reply.error.code
}

beforeEach(() => {
  settings = { agentBrowserUseEnabled: true }
  reached = []
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getAgentBrowserUseSettings').mockImplementation(() => settings)
  for (const command of [
    'browserCookieGet',
    'browserCookieSet',
    'browserCookieDelete',
    'browserProfileImportFromBrowser',
    'browserProfileListSourceSites',
    'browserProfileCookieRefreshSource',
    'browserProfileRefreshCookies'
  ] as const) {
    vi.spyOn(runtime, command).mockImplementation(async () => {
      reached.push(command)
      throw new BrowserError('reached_browser', 'The browser was called.')
    })
  }
  dispatcher = new RpcDispatcher({
    runtime,
    methods: [...BROWSER_EXTRA_METHODS, ...BROWSER_PROFILE_METHODS]
  })
})

afterEach(() => {
  const profile = createDefaultLocalOrcaProfile(1)
  initializeActiveTeamProfile(ROOT, profile)(undefined)
  observeActiveTeamSession(ROOT, profile.id, undefined)
})

it("refuses an agent's cookie calls when the team turned agent cookie access off", async () => {
  joinTeam({ 'browser.agentCookieAccess': false })
  for (const [method, params] of COOKIE_CALLS) {
    expect(await call(method, params, AGENT), method).toBe('browser_cookie_access_disabled')
    expect(await call(method, params, REMOTE_AGENT), method).toBe('browser_cookie_access_disabled')
  }
  expect(reached).toEqual([])
})

it('refuses cookie import for everyone when the team turned it off', async () => {
  joinTeam({ 'browser.cookieImport': false })
  for (const [method, params] of IMPORT_CALLS) {
    expect(await call(method, params, PERSON), method).toBe('browser_cookie_import_disabled')
    expect(await call(method, params, AGENT), method).toBe('browser_cookie_import_disabled')
  }
  expect(reached).toEqual([])
})

it('keeps the host permission check alongside a team that allows cookies', async () => {
  joinTeam({ 'browser.agentCookieAccess': true, 'browser.cookieImport': true })
  expect(await call('browser.cookie.get', {}, AGENT)).toBe('reached_browser')
  expect(await call(...IMPORT_CALLS[0], PERSON)).toBe('reached_browser')
  settings.agentBrowserUseEnabled = false
  expect(await call('browser.cookie.get', {}, AGENT)).toBe('agent_browser_use_disabled')
  expect(await call(...IMPORT_CALLS[0], PERSON)).toBe('reached_browser')
  expect(reached).toEqual([
    'browserCookieGet',
    'browserProfileImportFromBrowser',
    'browserProfileImportFromBrowser'
  ])
})
