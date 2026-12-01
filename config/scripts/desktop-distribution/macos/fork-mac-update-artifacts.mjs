import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { extractFile } from '@electron/asar'
import { parse, stringify } from 'yaml'
import { darwinVersionForMacos } from '../../../../src/shared/updater/requirements/macos-darwin-floor.ts'
import { createUpdateManifestReleaseInfo } from '../../release/publication/update-manifest-release-info.cjs'

const [command, app, assets] = process.argv.slice(2)
const {
  TAG,
  ORCA_FORK_MAC_VERSION: version,
  GITHUB_SHA: commit,
  MACOS_SIGNING,
  APPLE_TEAM_ID
} = process.env
const lambdaTagVersion = /^lambda-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-[0-9a-f]{12}$/
assert.ok(
  version && TAG && lambdaTagVersion.exec(TAG)?.[1] === version,
  'Invalid Lambda tag/version'
)
assert.match(commit ?? '', /^[0-9a-f]{40}$/, 'Missing exact source commit')
assert.ok(MACOS_SIGNING === 'developer-id' || MACOS_SIGNING === 'ad-hoc')
const developerId = MACOS_SIGNING === 'developer-id'
if (developerId) {
  assert.match(APPLE_TEAM_ID ?? '', /^[A-Z0-9]{10}$/)
}
const resources = join(app, 'Contents', 'Resources')
const plist = join(app, 'Contents', 'Info.plist')

function plistValue(key) {
  return execFileSync('plutil', ['-extract', key, 'raw', plist], { encoding: 'utf8' }).trim()
}

function verifyAppIdentity() {
  const upstreamVersion = JSON.parse(readFileSync('package.json', 'utf8')).version
  assert.equal(plistValue('CFBundleIdentifier'), 'com.stablyai.orca')
  assert.equal(plistValue('CFBundleShortVersionString'), upstreamVersion)
  assert.equal(
    execFileSync('lipo', ['-archs', join(app, 'Contents', 'MacOS', 'Orca')], {
      encoding: 'utf8'
    }).trim(),
    'arm64'
  )
  assert.equal(
    readFileSync(join(resources, 'fork-mac-release'), 'utf8').trim(),
    developerId ? `developer-id:${TAG}:${APPLE_TEAM_ID}` : 'manual'
  )
  const build = JSON.parse(readFileSync(join(resources, 'orca-local-build.json'), 'utf8'))
  assert.equal(build.commit, commit)
  assert.equal(build.platform, 'darwin')
  assert.equal(build.architecture, 'arm64')
  assert.equal(build.version, upstreamVersion)
  const desktop = JSON.parse(extractFile(join(resources, 'app.asar'), 'package.json').toString())
  const cli = JSON.parse(
    readFileSync(join(resources, 'app.asar.unpacked', 'out', 'package.json'), 'utf8')
  )
  assert.equal(desktop.version, upstreamVersion)
  assert.equal(cli.version, upstreamVersion)

  const appUpdate = join(resources, 'app-update.yml')
  if (developerId) {
    assert.deepEqual(parse(readFileSync(appUpdate, 'utf8')), {
      provider: 'generic',
      url: 'https://github.com/thonra/orca/releases/download',
      updaterCacheDirName: 'thonra-orca-updater'
    })
  } else {
    assert.equal(existsSync(appUpdate), false)
  }
}

async function writeManifest() {
  assert.ok(developerId && assets, 'Updater metadata requires a Developer ID ZIP')
  const path = `${TAG}-macos-arm64.zip`
  const zip = join(assets, path)
  const size = statSync(zip).size
  assert.ok(size > 0, 'Empty updater ZIP')
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(zip)) {
    hash.update(chunk)
  }
  const sha512 = hash.digest('base64')
  const manifest = {
    version,
    files: [{ url: path, sha512, size }],
    path,
    sha512,
    ...createUpdateManifestReleaseInfo(),
    minimumSystemVersion: darwinVersionForMacos(plistValue('LSMinimumSystemVersion')),
    releaseDate: new Date().toISOString()
  }
  const manifestPath = join(assets, 'latest-mac.yml')
  writeFileSync(manifestPath, stringify(manifest), { flag: 'wx' })
  assert.deepEqual(parse(readFileSync(manifestPath, 'utf8')), manifest)
}

if (command === 'verify-app') {
  verifyAppIdentity()
} else if (command === 'write-manifest') {
  await writeManifest()
} else {
  throw new Error('Expected verify-app or write-manifest')
}
