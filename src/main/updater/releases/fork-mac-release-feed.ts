import { net } from 'electron'
import { valid } from 'semver'
import { parse } from 'yaml'
import { z } from 'zod'
import type { UpdateInfo } from 'electron-updater'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { readManifestDaemonProtocolVersion } from '../../../shared/updater/daemon-protocol-downgrade'
import {
  FORK_MAC_RELEASE_REPO,
  FORK_MAC_RELEASES_URL,
  lambdaMacTagVersion
} from '../../../shared/updater/fork-mac-release'
import { FETCH_TIMEOUT_MS, requestReleaseHead } from './updater-release-readiness'
import { compareVersions } from './updater-fallback'
import type { DatedReleaseTag } from './updater-release-delay'

const MANIFEST_NAME = 'latest-mac.yml'
const releaseSchema = lazyZodSchema(() =>
  z.object({
    tag_name: z.string(),
    draft: z.literal(false),
    prerelease: z.literal(false),
    published_at: z.string().nullable(),
    assets: z.array(z.object({ name: z.string(), state: z.string() }))
  })
)
const manifestSchema = lazyZodSchema(() =>
  z.object({
    version: z.string(),
    path: z.string(),
    sha512: z.string(),
    files: z.tuple([
      z.object({
        url: z.string(),
        sha512: z.string().regex(/^[A-Za-z0-9+/]{85}[AQgw]==$/),
        size: z.number().int().positive()
      })
    ]),
    minimumSystemVersion: z
      .string()
      .refine((version) => valid(version) !== null)
      .optional()
  })
)

export type ForkMacRelease = DatedReleaseTag & { manifestUploaded: boolean; zipUploaded: boolean }

export function forkMacReleasePage(tag: string): string {
  return `${FORK_MAC_RELEASES_URL}/tag/${tag}`
}

function zipName(tag: string): string {
  return `${tag}-macos-arm64.zip`
}

export async function listForkMacUpdateReleases(): Promise<ForkMacRelease[]> {
  const url = `https://api.github.com/repos/${FORK_MAC_RELEASE_REPO}/releases`
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const releases: ForkMacRelease[] = []
  const versions = new Set<string>()
  for (let page = 1; ; page++) {
    const response = await net.fetch(`${url}?per_page=100&page=${page}`, {
      signal,
      redirect: 'error'
    })
    if (!response.ok) {
      throw new Error(`Lambda releases request failed (HTTP ${response.status})`)
    }
    const entries: unknown = await response.json()
    if (!Array.isArray(entries)) {
      throw new Error('Invalid Lambda releases response')
    }
    for (const entry of entries) {
      const result = releaseSchema.safeParse(entry)
      if (!result.success) {
        continue
      }
      const { tag_name: tag, assets, published_at: publishedAt } = result.data
      const version = lambdaMacTagVersion(tag)
      if (!version) {
        continue
      }
      if (versions.has(version)) {
        throw new Error(`More than one Lambda release uses version ${version}`)
      }
      versions.add(version)
      const manifestUploaded = assets.some(
        (asset) => asset.name === MANIFEST_NAME && asset.state === 'uploaded'
      )
      const zipUploaded = assets.some(
        (asset) => asset.name === zipName(tag) && asset.state === 'uploaded'
      )
      if (manifestUploaded || zipUploaded) {
        const timestamp = Date.parse(publishedAt ?? '')
        releases.push({
          tag,
          version,
          releasedAt: Number.isFinite(timestamp) ? timestamp : null,
          manifestUploaded,
          zipUploaded
        })
      }
    }
    if (entries.length < 100) {
      return releases.sort((left, right) => compareVersions(right.version, left.version))
    }
  }
}

type ForkMacUpdateInfo = UpdateInfo & { vendor: { daemonProtocolVersion: number } }

export function parseForkMacUpdateManifest(tag: string, text: string): ForkMacUpdateInfo | null {
  const version = lambdaMacTagVersion(tag)
  const path = zipName(tag)
  let data: unknown
  try {
    data = parse(text)
  } catch {
    return null
  }
  const result = manifestSchema.safeParse(data)
  const daemonProtocolVersion = readManifestDaemonProtocolVersion(data)
  if (!result.success || !version || daemonProtocolVersion === null) {
    return null
  }
  const manifest = result.data
  const [file] = manifest.files
  if (
    manifest.version !== version ||
    manifest.path !== path ||
    file.url !== path ||
    manifest.sha512 !== file.sha512
  ) {
    return null
  }
  const { sha512, size } = file
  return {
    version,
    path,
    sha512,
    files: [{ url: path, sha512, size }],
    vendor: { daemonProtocolVersion },
    releaseDate: '',
    minimumSystemVersion: manifest.minimumSystemVersion
  }
}

export async function getForkMacUpdateManifest(
  release: ForkMacRelease
): Promise<ForkMacUpdateInfo | null> {
  if (!release.manifestUploaded || !release.zipUploaded) {
    return null
  }
  const baseUrl = `${FORK_MAC_RELEASES_URL}/download/${release.tag}`
  const response = await net.fetch(`${baseUrl}/${MANIFEST_NAME}`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  })
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`Lambda update manifest request failed (HTTP ${response.status})`)
  }
  const info = parseForkMacUpdateManifest(release.tag, await response.text())
  if (!info) {
    return null
  }
  const asset = await requestReleaseHead(`${baseUrl}/${zipName(release.tag)}`)
  if (asset?.statusCode === 404) {
    return null
  }
  if (!asset || asset.statusCode < 200 || asset.statusCode >= 400) {
    throw new Error('Could not verify the Lambda update ZIP on GitHub')
  }
  return info
}

export function forkMacUpdateZipUrl(tag: string): URL {
  return new URL(`${FORK_MAC_RELEASES_URL}/download/${tag}/${zipName(tag)}`)
}
