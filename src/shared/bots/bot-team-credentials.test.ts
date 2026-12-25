import { expect, it } from 'vitest'
import {
  refusedTeamCredential,
  teamCredentialLevel,
  teamCredentialRefusal
} from './bot-team-credentials'

it.each([
  ['a known key format', 'Use xoxb-1234567890-abcdef in a pinch'],
  ['a key block', '-----BEGIN PRIVATE KEY-----\nY2FuYXJ5\n-----END PRIVATE KEY-----'],
  ['a key in an address', 'https://tools.example.com/mcp?api_key=canary'],
  ['a sign-in in an address', 'https://owner:hunter2@example.com/repo'],
  ['a database address', 'DATABASE_URL=postgres://admin:s3cr3tPass@db.internal/prod'],
  ['a hex key', 'API_KEY=9f86d081884c7d659a2feaa0c55ad015'],
  ['a mixed key', 'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'],
  ['a basic sign-in', 'Authorization: Basic dXNlcjpwYXNzd29yZA=='],
  ['a UUID token', 'token: 550e8400-e29b-41d4-a716-446655440000'],
  ['a recovery key', 'Secret: ABCD-1234-EFGH-5678'],
  ['a strong password mid-sentence', 'The password is now Xk29fj3kLmQp81, ask me first.'],
  ['a password with symbols', 'Password: vR7#kq!Zt2@w'],
  ['a key on a later line', 'Keep tokens: private.\n\n"accessToken": "a8Kd02LsQ9xPz41B",']
])('refuses %s', (_name, text) => {
  expect(teamCredentialLevel(text)).toBe('secret')
})

it.each([
  'Check that the authorization logic is correct.',
  'Never print tokens: redact them first.',
  'Password: ask the owner',
  'NODE_ENV=production',
  'Confirm that authorization: basic authentication is off (RFC7235).',
  'Token is getUserIdToken() from oauth2ClientCredentials.',
  'Cookies: SameSite=Lax; Max-Age=3600',
  'DATABASE_URL=postgres://admin:$DB_PASSWORD@db/app'
])('only reminds about %s', (text) => {
  expect(teamCredentialLevel(text)).toBe('mention')
})

it('says nothing about text that names no credential', () => {
  expect(teamCredentialLevel('Review changes at commit 9f86d081884c7d659a2f.')).toBeNull()
})

it('reads its own refusal back and no other message', () => {
  const place = { field: 'soul', bot: 'Planner' } as const
  expect(refusedTeamCredential(teamCredentialRefusal(place))).toEqual(place)
  expect(refusedTeamCredential('This preset changed in another window.')).toBeNull()
})
