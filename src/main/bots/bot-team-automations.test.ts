import { expect, it } from 'vitest'
import { matchesWebhookCall } from '../../../cloud/packages/connector-contract/src/webhook-matcher'
import type { Automation } from '../../shared/automations/automation-definition'
import { EVENT_ONLY_SCHEDULE } from '../../shared/automation-event-triggers'
import { snapshotTeamAutomations } from './bot-team-automations'

it('keeps portable automation intent without copying bound destinations or once-only work', () => {
  const source: Automation = {
    id: 'source-rule-id',
    creationKey: 'source-create-key',
    name: 'Review incoming changes',
    prompt: 'Read the event and write a summary.',
    precheck: null,
    agentId: 'codex',
    bot: {
      botId: 'source-bot-id',
      runsIn: 'chat',
      chat: { sessionId: 'source-session-id' },
      resultsTo: { channel: 'source-channel-id', ref: 'source-channel-ref' },
      letBotReact: true
    },
    on: [
      {
        id: 'source-trigger-id',
        source: 'github',
        event: 'issue_opened',
        in: ['source-repository'],
        from: ['source-person'],
        textContains: 'Release notes'
      },
      {
        id: 'source-mail-id',
        source: 'gmail',
        event: 'new_email',
        account: 'source-google-account',
        from: ['source-mailbox'],
        subjectContains: 'Weekly overview'
      },
      {
        id: 'source-calendar-id',
        source: 'calendar',
        event: 'starting_soon',
        calendar: 'source-calendar',
        minutesBefore: 15
      },
      {
        id: 'source-hook-id',
        source: 'webhook',
        event: 'call',
        rev: 1,
        where: [
          { path: 'severity', op: '=', values: ['failure'] },
          { path: 'body.project', op: '=', values: ['website'] },
          { path: 'body.hint', op: '=', values: [`orcawh_${'x'.repeat(43)}`] },
          { path: 'body.workspaceId', op: '=', values: ['source-workspace-id'] }
        ],
        textContains: 'release checklist'
      }
    ],
    projectId: '',
    executionTargetType: 'local',
    executionTargetId: 'local',
    schedulerOwner: 'local_host_service',
    workspaceMode: 'existing',
    workspaceId: 'source-workspace-id',
    baseBranch: null,
    reuseSession: false,
    timezone: 'Europe/Paris',
    timezoneExplicit: true,
    ...EVENT_ONLY_SCHEDULE,
    enabled: true,
    nextRunAt: 1000,
    createdAt: 100,
    updatedAt: 200,
    missedRunPolicy: 'run_once_within_grace',
    missedRunGraceMinutes: 720
  }
  const portable = snapshotTeamAutomations(
    [source, { ...source, id: 'source-must-be-omitted', once: { by: 5000 } }],
    new Map([['source-bot-id', 'reviewer']])
  )
  expect(portable).toHaveLength(1)
  expect(portable[0]).toMatchObject({
    roleId: 'reviewer',
    title: 'Review incoming changes',
    runsIn: 'chat',
    results: 'slack-channel',
    wake: true,
    timezone: 'Europe/Paris',
    events: [
      { source: 'github', event: 'issue_opened', textContains: 'Release notes' },
      { source: 'gmail', event: 'new_email', textContains: 'Weekly overview' },
      { source: 'calendar', event: 'starting_soon', minutesBefore: 15 },
      {
        source: 'webhook',
        event: 'call',
        where: [
          { path: 'body.severity', op: '=', values: ['failure'] },
          { path: 'body.project', op: '=', values: ['website'] }
        ],
        textContains: 'release checklist',
        requiresConditionSetup: true
      }
    ]
  })
  const event = portable[0].events!.find(({ source }) => source === 'webhook')!
  const matches = (severity: string, text: string): boolean =>
    matchesWebhookCall(event, { headers: {}, body: { severity, text, project: 'website' } })
  expect(matches('failure', 'release checklist')).toBe(true)
  expect(matches('notice', 'release checklist')).toBe(false)
  expect(matches('failure', 'different message')).toBe(false)
  const exported = JSON.stringify(portable)
  expect(exported).not.toContain('source-')
  expect(exported).not.toContain('orcawh_')
  expect(exported).not.toMatch(/enabled|nextRunAt|missedRunGrace/)
})
