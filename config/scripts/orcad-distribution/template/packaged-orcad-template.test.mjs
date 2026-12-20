import { isOrcadNativeBinaryArtifact } from '../../../../src/shared/remote-runtime/orcad-distribution/orcad-standalone-artifacts.ts'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pinnedNodeRuntimeAsset } from '../../../../src/shared/node-runtime/node-runtime-pin.ts'
import {
  ORCAD_MOBILE_WEB_MANIFEST,
  ORCAD_NODE_RUNTIME_MARKER_FILENAME,
  ORCAD_SERVER_TARGET_FILENAME,
  ORCAD_TEMPLATE_MANIFEST_FILENAME,
  ORCAD_TEMPLATE_TARGETS_DIR,
  orcadMobileWebAssetFilenames,
  orcadTemplateCommonFilenames,
  orcadTemplateTargetFilenames
} from '../../../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'

const require = createRequire(import.meta.url)
const {
  assertOrcadTemplateBuilt,
  finalizePackagedOrcadTemplate,
  orcadTemplateMacEntitlements,
  verifyPackagedOrcadTemplateForTarget
} = require('./packaged-orcad-template.cjs')
const { verifyPackagedOrcadTemplate } = require('./verify-packaged-orcad-template.cjs')

const appleSilicon = {
  platform: 'darwin',
  arch: 'arm64',
  env: { ORCA_FORK_MAC_RELEASE: '1', ORCA_FORK_MAC_TEMPLATE_PROFILE: 'apple-silicon' }
}

function executableHeader(target) {
  const header = Buffer.alloc(64)
  if (target === 'darwin-arm64') {
    header.writeUInt32LE(0xfeedfacf, 0)
    header.writeUInt32LE(0x0100000c, 4)
    header.writeUInt32LE(2, 12)
  } else {
    header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1])
    header.writeUInt16LE(2, 16)
    header.writeUInt16LE(62, 18)
  }
  return header
}

function fixtureTemplate(resources, targets) {
  const template = join(resources, 'orcad-template')
  const mobileManifest = '{"assets":[{"path":"index.html"}]}'
  const write = (directory, filename, content) => {
    const path = join(directory, filename)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
    return [filename, createHash('sha256').update(content).digest('hex')]
  }
  const commonSha256 = Object.fromEntries(
    orcadTemplateCommonFilenames(orcadMobileWebAssetFilenames(mobileManifest)).map((filename) =>
      write(template, filename, filename === ORCAD_MOBILE_WEB_MANIFEST ? mobileManifest : filename)
    )
  )
  const targetManifests = Object.fromEntries(
    targets.map((target) => {
      const files = orcadTemplateTargetFilenames(target).map((filename) => {
        if (isOrcadNativeBinaryArtifact(filename)) {
          return write(
            join(template, ORCAD_TEMPLATE_TARGETS_DIR, target),
            filename,
            executableHeader(target)
          )
        }
        const content =
          filename === ORCAD_SERVER_TARGET_FILENAME
            ? target
            : filename === ORCAD_NODE_RUNTIME_MARKER_FILENAME
              ? pinnedNodeRuntimeAsset(target).executableSha256
              : filename
        return write(join(template, ORCAD_TEMPLATE_TARGETS_DIR, target), filename, content)
      })
      return [target, { files: Object.fromEntries(files) }]
    })
  )
  write(
    template,
    ORCAD_TEMPLATE_MANIFEST_FILENAME,
    JSON.stringify({ schemaVersion: 3, commonSha256, targets: targetManifests })
  )
}

it('packages an exact arm64 template only in the Apple Silicon Lambda profile', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'orca-arm64-template-'))
  try {
    const resources = join(scratch, 'out')
    expect(() => assertOrcadTemplateBuilt(scratch, appleSilicon.env)).toThrow(/template.*missing/)
    fixtureTemplate(resources, ['darwin-arm64'])
    expect(() =>
      verifyPackagedOrcadTemplateForTarget(resources, { ...appleSilicon, env: {} })
    ).toThrow(/target manifest inventory mismatch/)
    await finalizePackagedOrcadTemplate(resources, {
      ...appleSilicon,
      signMacBinary: (path) => {
        expect(path).toContain('darwin-arm64')
      }
    })
    verifyPackagedOrcadTemplateForTarget(resources, appleSilicon)

    fixtureTemplate(resources, ['darwin-arm64', 'linux-x64-glibc217'])
    expect(() => verifyPackagedOrcadTemplateForTarget(resources, appleSilicon)).toThrow(
      /target manifest inventory mismatch/
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})

it.each([
  { ...appleSilicon, platform: 'linux' },
  { ...appleSilicon, arch: 'x64' },
  { ...appleSilicon, env: { ORCA_FORK_MAC_TEMPLATE_PROFILE: 'apple-silicon' } },
  { ...appleSilicon, env: { ...appleSilicon.env, ORCA_FORK_MAC_TEMPLATE_PROFILE: 'typo' } }
])('rejects the profile on an invalid output or mode', (options) => {
  expect(() => verifyPackagedOrcadTemplateForTarget('unused', options)).toThrow(
    /fork Mac arm64 release|Unknown ORCA_FORK_MAC_TEMPLATE_PROFILE/
  )
})

it('accepts a compatibility slot for its selected standard target', () => {
  const resources = mkdtempSync(join(tmpdir(), 'orca-compat-template-'))
  try {
    fixtureTemplate(resources, ['linux-x64-glibc', 'linux-x64-glibc217'])
    verifyPackagedOrcadTemplate(resources, ['linux-x64-glibc'])
  } finally {
    rmSync(resources, { recursive: true, force: true })
  }
})

const ENTITLEMENTS = '/repo/resources/build/entitlements.mac.plist'
const TEMPLATE_DIR = join('/app/Contents/Resources', 'orcad-template')

describe('orcadTemplateMacEntitlements', () => {
  it('gives the orcad server binary the app entitlements', () => {
    const orcad = join(TEMPLATE_DIR, 'targets', 'darwin-arm64', 'orcad')
    expect(orcadTemplateMacEntitlements(orcad, ENTITLEMENTS)).toBe(ENTITLEMENTS)
  })

  it('signs other template binaries with default entitlements', () => {
    for (const path of [
      join('/app/Contents/Resources', 'ripgrep', 'darwin-arm64', 'rg'),
      join(TEMPLATE_DIR, 'targets', 'darwin-x64', 'orcad-browser'),
      join(TEMPLATE_DIR, 'targets', 'darwin-x64', 'orcad.node'),
      join(TEMPLATE_DIR, 'orcad', 'addon.node')
    ]) {
      expect(orcadTemplateMacEntitlements(path, ENTITLEMENTS)).toBeUndefined()
    }
  })
})
