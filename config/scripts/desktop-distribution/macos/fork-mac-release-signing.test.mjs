import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const script = join(import.meta.dirname, 'fork-mac-release-signing.sh')
const originalSearchList = '/runner/login keychain.db\n/Library/Keychains/System.keychain\n'
const certificateHash = 'F16CD3C54C7F83CEA4BF1A3E6A0819C8AAA8E4A1528FD144715F350643D2DF3A'
const signingHash = '0123456789ABCDEF0123456789ABCDEF01234567'
const mock = String.raw`#!/bin/bash
set -eu
tool=$(basename "$0")
case "$tool $1" in
  'security list-keychains')
    if [[ $# == 3 ]]; then
      sed 's/.*/    "&"/' "$RUNNER_TEMP/search-list"
    else
      shift 4
      printf '%s\n' "$@" > "$RUNNER_TEMP/search-list"
    fi ;;
  'security create-keychain') touch "$4" ;;
  'security import')
    [[ "$*" == *' -T /usr/bin/codesign' ]] || exit 1
    [[ $(stat -f '%Lp' "$2") == 600 ]] ;;
  'security set-key-partition-list')
    [[ "$*" == *' -S apple-tool:,apple: -s -k '* ]] || exit 1
    [[ "$SCENARIO" != acl-fails ]] || exit 1
    touch "$RUNNER_TEMP/key-access" ;;
  'security delete-keychain') touch "$RUNNER_TEMP/keychain-deleted" ;;
  'security find-certificate')
    if [[ "$SCENARIO" != bad-intermediate ]]; then
      printf 'SHA-256 hash: %s\n' "$CERTIFICATE_HASH"
    fi ;;
  'security find-identity')
    printf '  1) %s "Developer ID Application: Fixture (SYNTHETIC1)"\n' "$SIGNING_HASH" ;;
  'openssl rand') printf 'fixture-keychain-password\n' ;;
  'curl --proto') shift 10; printf 'invalid fixture certificate' > "$1" ;;
  'codesign --force')
    [[ "$2" == --sign && "$3" == "$SIGNING_HASH" && "$4" == --keychain ]] || exit 1
    [[ "$6 $7 $8" == '--options runtime --timestamp' ]] || exit 1
    [[ -f "$RUNNER_TEMP/key-access" ]] || exit 1
    grep -Fxq "$5" "$RUNNER_TEMP/search-list" || exit 1
    tail -n +2 "$RUNNER_TEMP/search-list" | cmp - "$RUNNER_TEMP/original-search-list" || exit 1
    if [[ "$SCENARIO" == probe-fails ]]; then
      echo 'The specified item could not be found in the keychain. fixture-sensitive-detail' >&2
      exit 1
    fi
    touch "$RUNNER_TEMP/probe-signed" ;;
  'codesign --verify')
    [[ "$*" == *'certificate leaf[subject.OU] = "SYNTHETIC1"'* ]] ;;
  'codesign --display')
    printf 'CodeDirectory flags=0x10000(runtime)\n'
    if [[ "$SCENARIO" != missing-timestamp ]]; then printf 'Timestamp=fixture\n'; fi ;;
  'pnpm exec')
    [[ -f "$RUNNER_TEMP/probe-signed" ]] || exit 1
    [[ "$CSC_NAME" == "$SIGNING_HASH" && -f "$CSC_KEYCHAIN" ]] || exit 1
    if env | grep -Eq '^CSC_(LINK|KEY_PASSWORD)='; then exit 1; fi
    touch "$RUNNER_TEMP/builder-ran"
    [[ "$SCENARIO" != builder-fails ]] ;;
  'codesign --sign'|'security unlock-keychain'|'security set-keychain-settings')
    ;;
  *) exit 1 ;;
esac
`

it.skipIf(process.platform !== 'darwin').each([
  ['success', 0, true],
  ['probe-fails', 1, false],
  ['missing-timestamp', 1, false],
  ['acl-fails', 1, false],
  ['builder-fails', 1, true],
  ['bad-intermediate', 1, false]
])('restores the runner keychain search list on %s', (scenario, status, builderRan) => {
  const scratch = mkdtempSync(join(tmpdir(), 'fork-mac-signing-test-'))
  try {
    const mockPath = join(scratch, 'mock')
    writeFileSync(mockPath, mock, { mode: 0o700 })
    for (const name of ['security', 'openssl', 'codesign', 'pnpm', 'curl']) {
      symlinkSync(mockPath, join(scratch, name))
    }
    writeFileSync(join(scratch, 'search-list'), originalSearchList)
    writeFileSync(join(scratch, 'original-search-list'), originalSearchList)
    const result = spawnSync('/bin/bash', [script, 'package'], {
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: `${scratch}:/usr/bin:/bin`,
        RUNNER_TEMP: scratch,
        APPLE_TEAM_ID: 'SYNTHETIC1',
        CSC_LINK: 'Zml4dHVyZQ==',
        CSC_KEY_PASSWORD: 'fixture-export-password',
        CERTIFICATE_HASH: certificateHash,
        SIGNING_HASH: signingHash,
        SCENARIO: scenario
      }
    })
    const entries = readdirSync(scratch)
    expect(result.status, result.stderr).toBe(status)
    expect(entries.includes('builder-ran')).toBe(builderRan)
    expect(entries).toContain('keychain-deleted')
    expect(entries.some((name) => name.startsWith('fork-mac-signing.'))).toBe(false)
    expect(readFileSync(join(scratch, 'search-list'), 'utf8')).toBe(originalSearchList)
    if (scenario === 'probe-fails') {
      expect(result.stderr).toContain('Developer ID probe could not use the signing identity')
    }
    if (scenario === 'bad-intermediate') {
      expect(result.stderr).toContain('did not match its pinned SHA-256')
    }
    if (scenario === 'acl-fails') {
      expect(result.stderr).toContain('Could not authorize Apple code signing tools')
    }
    expect(result.stderr).not.toContain('fixture-sensitive-detail')
    expect(result.stderr).not.toContain('fixture-export-password')
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
