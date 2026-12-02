import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { changeBotTeamPreset, listBotTeamPresets } from '../bots/bot-team-library'
import {
  BotTeamPresetConfigSchema,
  type BotTeamPresetConfig
} from '../../shared/bots/bot-team-library'
import { closeTestStores, createStore, testState } from './persistence-test-harness'
import { BotGroupStore } from '../bots/bot-group-store'
import Database from '../sqlite/sync-database'
import { profileStateDatabaseFile } from '../../shared/orca-profiles/profile-state-storage-paths'
import { newBotRecord } from '../bots/bot-new-record'

const config = {
  name: 'Development with QA',
  members: [
    {
      id: 'qa',
      name: 'QA',
      purpose: 'Verify the release',
      soul: 'Exercise the primary workflow.',
      agent: 'codex',
      permissionMode: 'ask',
      preferences: {
        home: 'target',
        sidebar: 'choose',
        lookAround: { on: true, every: 'mornings', weekdaysOnly: true, focus: 'Review failures' }
      }
    }
  ]
} satisfies BotTeamPresetConfig

describe('Bot team preset persistence', () => {
  it('counts only committed preset Bots as saved across a failed write and retry', async () => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-team-progress-'))
    const store = createStore()
    const db = new Database(profileStateDatabaseFile(testState.dir))
    try {
      const member = (name: string, roleId: string) => ({
        ...newBotRecord(
          { name, agent: 'codex' },
          1,
          { presetTeam: { deploymentId: 'team', roleId, tools: 'ask' } },
          []
        ),
        folder: roleId,
        folderWorkspaceId: `workspace-${roleId}`
      })
      const planner = member('Planner', 'planner')
      const reviewer = member('Reviewer', 'reviewer')
      store.saveBot(planner)
      await store.flushPendingOrThrowAsync()
      db.exec(`CREATE TRIGGER fail_fixture_member BEFORE INSERT ON profile_state_documents
        WHEN NEW.domain = 'bots' AND EXISTS (
          SELECT 1 FROM json_each(NEW.payload) WHERE json_extract(value, '$.name') = 'Reviewer'
        ) BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;`)
      store.saveBot(reviewer)
      await expect(store.flushPendingOrThrowAsync()).rejects.toThrow()
      expect(store.getBots().map(({ id }) => id)).toEqual([planner.id, reviewer.id])
      expect(store.getDurablePresetTeamBots().map(({ id }) => id)).toEqual([planner.id])
      db.exec('DROP TRIGGER fail_fixture_member')
      await store.flushPendingOrThrowAsync()
      expect(store.getDurablePresetTeamBots().map(({ id }) => id)).toEqual([
        planner.id,
        reviewer.id
      ])
    } finally {
      db.close()
      await closeTestStores()
      rmSync(testState.dir, { recursive: true, force: true })
    }
  })

  it('reads a deployed quartet back from the Bot Group catalog', () => {
    const db = new Database(':memory:')
    try {
      const groups = new BotGroupStore(db)
      const botIds = ['planner', 'engineer', 'reviewer', 'qa']
      groups.put({
        id: 'release-team',
        hostId: 'local',
        name: 'Release team',
        projectGroupId: 'release',
        presetDeployment: { fingerprint: 'reviewed-draft', botIds },
        revision: 1,
        createdAt: 1,
        folder: 'release-team',
        folderWorkspaceId: 'release-team-home',
        members: botIds.map((botId) => ({ botId, sessionId: `chat-${botId}` })),
        replyMode: { kind: 'mentions' }
      })
      expect(groups.listing().map((group) => group.presetDeployment?.botIds)).toEqual([botIds])
    } finally {
      db.close()
    }
  })

  it('reopens independently saved copies and fences stale updates after restoring an override', async () => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-team-presets-'))
    try {
      let store = createStore()
      expect(await listBotTeamPresets(store)).toEqual([])
      await expect(
        changeBotTeamPreset(store, {
          revision: null,
          config: {
            ...config,
            members: [{ ...config.members[0], soul: 'Password: fixture-value' }]
          }
        })
      ).rejects.toThrow('Remove credentials')
      const [override] = await changeBotTeamPreset(store, {
        id: 'development',
        revision: null,
        config
      })
      await changeBotTeamPreset(store, {
        revision: null,
        config: { ...config, name: 'QA copy' }
      })
      const results = await Promise.allSettled([
        changeBotTeamPreset(store, { id: 'development', revision: override.revision }),
        changeBotTeamPreset(store, { id: 'development', revision: override.revision, config })
      ])
      expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
      await closeTestStores()
      store = createStore()
      const [copy, ...extra] = await listBotTeamPresets(store)
      expect(extra).toEqual([])
      expect(copy.id).not.toBe('development')
      expect(copy.config).toEqual({ ...config, name: 'QA copy' })
      expect(store.getBots()).toEqual([])
    } finally {
      await closeTestStores()
      rmSync(testState.dir, { recursive: true, force: true })
    }
  })

  it('rejects access, deployment coordinates and runtime state in portable configuration', () => {
    const [member] = config.members
    for (const addition of [
      { slack: { teamId: 'foreign-account' } },
      { tools: 'full-access' },
      { homeTarget: { id: 'source-project' } },
      { preferences: { lookAround: { ...member.preferences.lookAround, since: 42 } } }
    ]) {
      expect(
        BotTeamPresetConfigSchema.safeParse({ ...config, members: [{ ...member, ...addition }] })
          .success
      ).toBe(false)
    }
  })

  it('restores the fixed role on an existing Investigation override without changing personal roles', async () => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-team-presets-'))
    try {
      let store = createStore()
      const oldConfig: BotTeamPresetConfig = {
        name: 'Local investigation',
        members: [{ id: 'analyst', name: 'Saved Analyst', purpose: 'Read evidence.', soul: '' }]
      }
      store.saveBotTeamPresets([
        {
          id: 'investigation',
          revision: 'fd8381af-13ea-49ce-a130-430a07dc5f54',
          config: oldConfig
        },
        {
          id: '9745f58c-7a7a-4c41-9ced-0c5a75b5f169',
          revision: '01669e06-21e1-49be-82ce-7c884cc31921',
          config: oldConfig
        }
      ])
      await store.flushPendingOrThrowAsync()
      await closeTestStores()
      store = createStore()
      const [builtIn, personal] = await listBotTeamPresets(store)
      expect(builtIn.config.members[0]).toEqual({
        ...oldConfig.members[0],
        agent: 'claude',
        permissionMode: 'ask',
        tools: 'reply-only'
      })
      expect(personal.config).toEqual(oldConfig)
    } finally {
      await closeTestStores()
      rmSync(testState.dir, { recursive: true, force: true })
    }
  })
})
