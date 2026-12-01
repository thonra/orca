import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const script = join(import.meta.dirname, 'fork-mac-release-signing.sh')
const submissionId = '00000000-0000-4000-8000-000000000001'
const mock = String.raw`#!/bin/bash
set -eu
case "$(basename "$0") $1" in
  'date +%s') printf '1760000000\n' ;;
  'xcrun --find') printf '%s/notarytool\n' "$RUNNER_TEMP" ;;
  'xcrun notarytool') shift; exec "$RUNNER_TEMP/notarytool" "$@" ;;
  'xcrun stapler') printf 'staple\n' >> "$RUNNER_TEMP/calls" ;;
  'openssl pkey'|'codesign --verify') ;;
  'codesign --display') printf 'fixture signature\nTimestamp=fixture\n' ;;
  'notarytool submit')
    printf 'submit\n' >> "$RUNNER_TEMP/calls"
    printf '{"id":"%s"}\n' "$FIXTURE_ID" ;;
  'notarytool wait')
    printf 'wait %s\n' "$4" >> "$RUNNER_TEMP/calls"
    [[ "$2" == "$FIXTURE_ID" && "$3" == --timeout ]] || exit 1
    if [[ "$SCENARIO" == invalid ]]; then
      printf '{"id":"%s","status":"Invalid"}\n' "$FIXTURE_ID"
    else
      exit 1
    fi ;;
  'notarytool info')
    printf 'info\n' >> "$RUNNER_TEMP/calls"
    [[ "$2" == "$FIXTURE_ID" ]] || exit 1
    case "$SCENARIO" in
      in-progress) status='In Progress' ;;
      rejected) status=Rejected ;;
      api-error) printf 'HTTP 401 fixture-private-error\n' >&2; exit 1 ;;
      network-error) printf 'connection timed out fixture-private-error\n' >&2; exit 1 ;;
      wrong-id) printf '{"id":"00000000-0000-4000-8000-000000000002","status":"Accepted"}\n'; exit 0 ;;
      *) status=Accepted ;;
    esac
    printf '{"id":"%s","status":"%s","extra":"fixture-private-error"}\n' "$FIXTURE_ID" "$status" ;;
  'notarytool log')
    printf 'log\n' >> "$RUNNER_TEMP/calls"
    printf '{"statusCode":4000,"issues":[{"path":"Orca.app","message":"Invalid signature"}],"extra":"fixture-private-error"}\n' ;;
  *) exit 1 ;;
esac
`

function runFixture(scenario, mode, id = submissionId, budget = 3900) {
  const scratch = mkdtempSync(join(tmpdir(), 'fork-notary-test-'))
  try {
    const mockPath = join(scratch, 'mock')
    writeFileSync(mockPath, mock, { mode: 0o700 })
    for (const name of ['xcrun', 'notarytool', 'openssl', 'codesign', 'date']) {
      symlinkSync(mockPath, join(scratch, name))
    }
    const result = spawnSync('/bin/bash', [script, mode, id], {
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: `${scratch}:/usr/bin:/bin`,
        RUNNER_TEMP: scratch,
        ...(mode === 'notarize' ? { APPLE_TEAM_ID: 'SYNTHETIC1' } : {}),
        NOTARY_WAIT_UNTIL: String(1760000000 + budget),
        APPLE_API_KEY_BASE64: 'Zml4dHVyZV9ub3Rhcnlfaw==',
        APPLE_API_KEY_ID: 'SYNTHETIC1',
        APPLE_API_ISSUER: '00000000-0000-4000-8000-000000000099',
        FIXTURE_ID: submissionId,
        SCENARIO: scenario
      }
    })
    expect(readdirSync(scratch).some((name) => name.startsWith('fork-mac-signing.'))).toBe(false)
    expect(result.stdout + result.stderr).not.toContain('fixture-private-error')
    const calls = join(scratch, 'calls')
    return {
      ...result,
      commands: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : []
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

it.skipIf(process.platform !== 'darwin').each([
  ['accepted', 0, 'Accepted', ['submit', 'wait 3600s', 'info', 'staple']],
  ['in-progress', 1, 'In Progress', ['submit', 'wait 3600s', 'info']],
  ['invalid', 1, 'Invalid signature', ['submit', 'wait 3600s', 'log']],
  ['rejected', 1, 'Rejected', ['submit', 'wait 3600s', 'info', 'log']],
  ['api-error', 1, 'authorization', ['submit', 'wait 3600s', 'info']],
  ['network-error', 1, 'network error', ['submit', 'wait 3600s', 'info']],
  ['wrong-id', 1, 'verdict is unknown', ['submit', 'wait 3600s', 'info']]
])('handles %s for the original Apple submission', (scenario, status, message, commands) => {
  const result = runFixture(scenario, 'notarize')
  expect(result.status, result.stderr).toBe(status)
  expect(result.commands).toEqual(commands)
  expect(result.stdout + result.stderr).toContain(submissionId)
  expect(result.stdout + result.stderr).toContain(message)
})

it.skipIf(process.platform !== 'darwin')('uses only the remaining job budget for polling', () => {
  const result = runFixture('accepted', 'notarize', submissionId, 120)
  expect(result.status, result.stderr).toBe(0)
  expect(result.commands).toEqual(['submit', 'wait 120s', 'info', 'staple'])
  const expired = runFixture('accepted', 'notarize', submissionId, 0)
  expect(expired.status).toBe(1)
  expect(expired.commands).toEqual([])
})

it.skipIf(process.platform !== 'darwin')(
  'looks up a UUID without submitting, waiting or stapling',
  () => {
    const result = runFixture('in-progress', 'status')
    expect(result.status, result.stderr).toBe(0)
    expect(result.commands).toEqual(['info'])
    expect(JSON.parse(result.stdout)).toEqual({ id: submissionId, status: 'In Progress' })
    const invalid = runFixture('in-progress', 'status', 'not-a-uuid')
    expect(invalid.status).toBe(1)
    expect(invalid.commands).toEqual([])
  }
)
