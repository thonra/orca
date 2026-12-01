import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const tagPattern = /^(?:lambda|f)-([^\s-]+)-[0-9a-f]{12}$/

function versionParts(version) {
  if (!versionPattern.test(version)) {
    return null
  }
  const parts = version.split('.').map(Number)
  return parts.every(Number.isSafeInteger) ? parts : null
}

function tagVersion(tag) {
  const version = tagPattern.exec(tag)?.[1]
  return version && versionParts(version) ? version : null
}

function compare(left, right) {
  const a = versionParts(left)
  const b = versionParts(right)
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

export function planLambdaRelease(version, releases, refs) {
  if (!versionParts(version)) {
    throw new Error('Use a Lambda version in X.Y.Z form')
  }
  const known = [
    ...releases.map(({ tag_name }) => tagVersion(tag_name)),
    ...refs.map(({ ref }) => tagVersion(ref.replace(/^refs\/tags\//, '')))
  ].filter(Boolean)
  if (known.includes(version)) {
    throw new Error(`Lambda version ${version} already has a release, draft, or tag`)
  }
  const highest = known.sort(compare).at(-1)
  if (highest && compare(version, highest) < 0) {
    throw new Error(`Lambda version ${version} must advance ${highest}`)
  }

  return (
    releases
      .filter(({ tag_name, draft, prerelease }) => !draft && !prerelease && tagVersion(tag_name))
      .sort((left, right) => compare(tagVersion(right.tag_name), tagVersion(left.tag_name)))[0]
      ?.tag_name ?? ''
  )
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [version, releasePath, ...refPaths] = process.argv.slice(2)
  const readPages = (path) => JSON.parse(readFileSync(path, 'utf8')).flat()
  console.log(planLambdaRelease(version, readPages(releasePath), refPaths.flatMap(readPages)))
}
