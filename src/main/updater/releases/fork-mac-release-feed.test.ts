import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { parseForkMacUpdateManifest } from './fork-mac-release-feed'

it('accepts only the ZIP and version belonging to the published arm64 fork tag', () => {
  const tag = 'lambda-0.9.10-51f7e1121301'
  const path = 'lambda-0.9.10-51f7e1121301-macos-arm64.zip'
  const sha512 = createHash('sha512').update('fixture').digest('base64')
  const manifest = {
    version: '0.9.10',
    path,
    sha512,
    vendor: { daemonProtocolVersion: 67 },
    files: [{ url: path, sha512, size: 7 }]
  }
  expect(parseForkMacUpdateManifest(tag, JSON.stringify(manifest))).toMatchObject(manifest)
  for (const vendor of [undefined, { daemonProtocolVersion: '67' }, { daemonProtocolVersion: 0 }]) {
    expect(parseForkMacUpdateManifest(tag, JSON.stringify({ ...manifest, vendor }))).toBeNull()
  }
  expect(parseForkMacUpdateManifest('f-0.9.10-51f7e1121301', JSON.stringify(manifest))).toBeNull()
  for (const url of [
    'https://github.com/stablyai/orca/releases/download/v1.4.300/orca-arm64.zip',
    '../lambda-0.9.10-51f7e1121301-macos-arm64.zip',
    'lambda-0.9.10-51f7e1121301-macos-x64.zip'
  ]) {
    expect(
      parseForkMacUpdateManifest(
        tag,
        JSON.stringify({ ...manifest, path: url, files: [{ url, sha512, size: 7 }] })
      )
    ).toBeNull()
  }
  expect(
    parseForkMacUpdateManifest(tag, JSON.stringify({ ...manifest, version: '1.4.300' }))
  ).toBeNull()
  expect(
    parseForkMacUpdateManifest(tag, JSON.stringify({ ...manifest, sha512: 'invalid' }))
  ).toBeNull()
  expect(parseForkMacUpdateManifest(tag, 'files: [')).toBeNull()
})
