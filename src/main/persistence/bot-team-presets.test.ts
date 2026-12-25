import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { changeBotTeamPreset, listBotTeamPresets } from '../bots/bot-team-library'
import {
  BotTeamPresetConfigSchema,
  type BotTeamPresetConfig
} from '../../shared/bots/bot-team-library'
import { refusedTeamCredential } from '../../shared/bots/bot-team-credentials'
import { closeTestStores, createStore, testState } from './persistence-test-harness'
import { BotGroupStore } from '../bots/bot-group-store'
import Database from '../sqlite/sync-database'
import { profileStateDatabaseFile } from '../../shared/orca-profiles/profile-state-storage-paths'
import { newBotRecord } from '../bots/bot-new-record'
import { saveNewBot } from '../bots/bot-controller-store'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'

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

function presetMember(name: string, roleId: string, deploymentId = 'team') {
  return {
    ...newBotRecord(
      { name, agent: 'codex' },
      1,
      { presetTeam: { deploymentId, roleId, tools: 'ask' } },
      []
    ),
    folder: roleId,
    folderWorkspaceId: `workspace-${roleId}`
  }
}

function rejectReviewerWrite(db: Database): void {
  db.exec(`CREATE TRIGGER fail_fixture_member BEFORE INSERT ON profile_state_documents
    WHEN NEW.domain = 'bots' AND EXISTS (
      SELECT 1 FROM json_each(NEW.payload) WHERE json_extract(value, '$.name') = 'Reviewer'
    ) BEGIN SELECT RAISE(ABORT, 'fixture write failure'); END;`)
}

describe('Bot team preset persistence', () => {
  it('counts only committed preset Bots as saved across a failed write and retry', async () => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-team-progress-'))
    const store = createStore()
    const db = new Database(profileStateDatabaseFile(testState.dir))
    try {
      const planner = presetMember('Planner', 'planner')
      const reviewer = presetMember('Reviewer', 'reviewer')
      store.saveBot(planner)
      await store.flushPendingOrThrowAsync()
      rejectReviewerWrite(db)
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

  it('rolls back a rejected preset member and discards only stopped pending members', async () => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-team-discard-'))
    const store = createStore()
    const db = new Database(profileStateDatabaseFile(testState.dir))
    try {
      const planner = presetMember('Planner', 'planner')
      const reviewer = presetMember('Reviewer', 'reviewer')
      const separate = presetMember('Separate pending member', 'other', 'another-team')
      store.saveBot(planner)
      await store.flushPendingOrThrowAsync()
      rejectReviewerWrite(db)
      await expect(saveNewBot(store, async () => reviewer, reviewer.presetTeam)).rejects.toThrow()
      expect(store.getBots().map(({ id }) => id)).toEqual([planner.id])

      store.saveBot(reviewer)
      store.saveBot(separate)
      await expect(store.flushPendingOrThrowAsync()).rejects.toThrow()
      expect(
        await store.discardUncommittedPresetTeamBots({
          hostId: LOCAL_EXECUTION_HOST_ID,
          deploymentId: 'team'
        })
      ).toBe(true)
      expect(store.getBots().map(({ id }) => id)).toEqual([planner.id, separate.id])
      db.exec('DROP TRIGGER fail_fixture_member')
      store.saveBot({ ...planner, name: 'Renamed planner' })
      await store.flushPendingOrThrowAsync()
      expect(store.getDurablePresetTeamBots().map(({ id, name }) => ({ id, name }))).toEqual([
        { id: planner.id, name: 'Renamed planner' },
        { id: separate.id, name: separate.name }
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
            members: [{ ...config.members[0], soul: 'Password: vR7#kq!Zt2@w' }]
          }
        })
      ).rejects.toThrow('Remove the credential')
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

  it('saves text that only names a credential, and refuses a real one by its place', async () => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-team-credentials-'))
    try {
      const store = createStore()
      const [member] = config.members
      const rule = {
        id: '3b1c2a52-6a0c-4f0e-8f0b-0d6a4a3f7a11',
        roleId: member.id,
        title: 'Access check: tokens',
        prompt: 'Check that the authorization logic is correct.',
        runsIn: 'chat' as const,
        results: 'chat' as const,
        wake: false,
        events: [
          {
            id: '9a4f5a0e-1f6b-4e0e-9f55-5b9e1a7f2c22',
            source: 'webhook' as const,
            event: 'call',
            where: [
              { path: 'body.summary', op: '=' as const, values: ['The password is expired'] }
            ],
            textContains: 'authorization: denied'
          }
        ]
      }
      const named = {
        name: 'Tokens: review team',
        automations: [rule],
        members: [
          {
            ...member,
            purpose: 'Check that the authorization logic is correct.',
            soul: 'Never print tokens: redact them first.\n\nNODE_ENV=production',
            presentation: { intro: 'Password: ask the owner' },
            assets: { starter: [{ path: 'SIGN-IN.md', text: 'Cookies: SameSite=Lax' }] }
          }
        ]
      } satisfies BotTeamPresetConfig
      const [saved] = await changeBotTeamPreset(store, { revision: null, config: named })
      expect(saved.config).toEqual(named)

      const key = '9f86d081884c7d659a2feaa0c55ad015'
      const refusal = (change: object): Promise<string> =>
        changeBotTeamPreset(store, {
          revision: null,
          config: BotTeamPresetConfigSchema.parse({ ...named, ...change })
        }).then(
          () => 'saved',
          (error: Error) => error.message
        )
      const inMember = (change: object) => ({ members: [{ ...named.members[0], ...change }] })
      const inRule = (change: object) => ({ automations: [{ ...rule, ...change }] })
      const refusals = await Promise.all([
        refusal(inMember({ purpose: `API key: ${key}` })),
        refusal(inMember({ soul: `Never print tokens: redact them.\nAPI_KEY=${key}` })),
        refusal(inMember({ presentation: { intro: `token: ${key}` } })),
        refusal(inMember({ assets: { starter: [{ path: 'SIGN-IN.md', text: `token=${key}` }] } })),
        refusal(inMember({ connections: { tools: ['sk-canary-1234567890'] } })),
        refusal(inRule({ prompt: `Use the token: ${key}` })),
        refusal(inRule({ events: [{ ...rule.events[0], textContains: `token: ${key}` }] })),
        refusal(inMember({ name: `QA token: ${key}` }))
      ])
      expect(refusals.map(refusedTeamCredential)).toEqual([
        { field: 'purpose', bot: 'QA' },
        { field: 'soul', bot: 'QA' },
        { field: 'intro', bot: 'QA' },
        { field: 'file', bot: 'QA', item: 'SIGN-IN.md' },
        { field: 'connections', bot: 'QA' },
        { field: 'automation-prompt', bot: 'QA', item: 'Access check: tokens' },
        { field: 'automation-filter', bot: 'QA', item: 'Access check: tokens' },
        { field: 'name' }
      ])
      expect(refusals.join()).not.toContain(key)
      const [event] = rule.events
      const withQuery = [
        { ...event.where[0], values: ['The token is at https://a.example/b?ref=c'] }
      ]
      expect(await refusal(inRule({ events: [{ ...event, where: withQuery }] }))).toContain(
        'portable webhook payload conditions'
      )
      expect(await listBotTeamPresets(store)).toHaveLength(1)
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
