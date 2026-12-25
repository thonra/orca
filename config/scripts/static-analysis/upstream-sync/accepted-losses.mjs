import fs from 'node:fs'
import path from 'node:path'

export const RECORD_DIRECTORY = 'docs/upstream-syncs'

export function recordPath(upstream) {
  return `${RECORD_DIRECTORY}/${upstream.slice(0, 12)}.json`
}

/** What an entry must repeat to accept a finding, so it can never cover anything else. */
function identityOf({ kind, side, file, name, replacement, lines }) {
  return kind === 'lines'
    ? { kind, side, file, lines }
    : kind === 'callers'
      ? { kind, side, file, name }
      : { kind, side, file, name, replacement }
}

function keyOf(finding) {
  return JSON.stringify(Object.values(identityOf(finding)))
}

function isEntry({ kind, side, file, lines }) {
  const isKnownKind =
    kind === 'lines' ? Array.isArray(lines) : /^(?:callers|definition)$/.test(kind)
  return isKnownKind && Boolean(side && file)
}

export function readAcceptedLosses(root, upstream) {
  const file = path.join(root, recordPath(upstream))
  if (!fs.existsSync(file)) {
    return []
  }
  const { accepted } = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Array.isArray(accepted) || !accepted.every(isEntry)) {
    throw new Error(`${recordPath(upstream)} is not in the form --draft writes.`)
  }
  return accepted
}

/** `unexplained`: accepted without a reason. `stale`: no longer lost, so the entry must go. */
export function applyAcceptedLosses(findings, accepted) {
  const byKey = new Map(accepted.map((entry) => [keyOf(entry), entry]))
  const lostKeys = new Set(findings.map(keyOf))
  const entryFor = (finding) => byKey.get(keyOf(finding))
  return {
    unaccepted: findings.filter((finding) => !entryFor(finding)),
    unexplained: findings.filter((finding) => {
      const entry = entryFor(finding)
      return entry !== undefined && !String(entry.reason ?? '').trim()
    }),
    stale: accepted.filter((entry) => !lostKeys.has(keyOf(entry)))
  }
}

/** Lists every current finding, keeping the reasons already written; new ones start empty and still fail. */
export function writeAcceptedDraft(root, upstream, findings, accepted) {
  const reasons = new Map(accepted.map((entry) => [keyOf(entry), entry.reason]))
  const file = path.join(root, recordPath(upstream))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const entries = findings.map((finding) => ({
    ...identityOf(finding),
    reason: reasons.get(keyOf(finding)) ?? ''
  }))
  fs.writeFileSync(file, `${JSON.stringify({ upstream, accepted: entries }, null, 2)}\n`)
}
