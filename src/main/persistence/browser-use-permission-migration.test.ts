import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { closeTestStores, createStore, testState, writeDataFile } from './persistence-test-harness'
vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

describe('stored browser permissions', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-default-cohorts-'))
    installFakeAppEnvironment({ getPath: () => testState.dir })
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  const legacyProfile = (settings: Record<string, unknown>) => ({
    schemaVersion: 1,
    repos: [],
    worktreeMeta: {},
    settings,
    ui: {},
    githubCache: { pr: {}, issue: {} },
    workspaceSession: {}
  })

  it('requires a stored browser grant and preserves each explicit choice across restart', async () => {
    expect(createStore().getSettings().agentBrowserUseEnabled).toBe(false)
    await closeTestStores()
    writeDataFile(legacyProfile({ browserUseEnabled: true }))

    const upgraded = createStore()
    expect(upgraded.getSettings().agentBrowserUseEnabled).toBe(false)
    upgraded.updateSettings({ agentBrowserUseEnabled: true })
    await upgraded.flushAsync()
    await closeTestStores()

    const enabled = createStore()
    expect(enabled.getSettings().agentBrowserUseEnabled).toBe(true)
    enabled.updateSettings({ agentBrowserUseEnabled: false })
    await enabled.flushAsync()
    await closeTestStores()
    expect(createStore().getSettings().agentBrowserUseEnabled).toBe(false)
  })
})
