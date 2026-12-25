import process from 'node:process'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import {
  applyAcceptedLosses,
  readAcceptedLosses,
  recordPath,
  writeAcceptedDraft
} from './accepted-losses.mjs'
import { compareSyncTrees } from './compare-sync-trees.mjs'
import { createGit } from './git-tree-snapshot.mjs'
import { currentHead, resolveSyncRevisions, syncBranchCommit } from './sync-merge-revisions.mjs'

// An upstream sync can drop code from either side without failing typecheck or a test.

const SCRIPT = 'config/scripts/static-analysis/upstream-sync/check-upstream-sync-ratchet.mjs'

function describeFinding(finding) {
  const { kind, side, file, name, callers, replacement, line, lines, fileGone, movedTo } = finding
  if (kind === 'callers') {
    const lost = `${file}: ${name ?? 'the whole module'} has no callers left`
    const from = side === 'both' ? 'both sides' : `the ${side} side`
    return callers ? `${lost}\n    on ${from} it was called from ${callers.join(', ')}` : lost
  }
  if (kind === 'definition') {
    const other = side === 'fork' ? 'upstream' : 'the fork'
    return `${file}: ${name} has the ${side} change, but ${other} added a second ${name} in ${replacement}`
  }
  const where = fileGone ? ' (file gone)' : movedTo ? ` (file is now ${movedTo})` : ''
  return [
    `${line ? `${file}:${line}` : file}${where}: gone from the ${side} side`,
    ...lines.map((text) => `    ${text}`)
  ].join('\n')
}

function report(title, findings) {
  if (findings.length > 0) {
    console.error(`\n${title}\n`)
    findings.forEach((finding) => console.error(`- ${describeFinding(finding)}`))
  }
}

function reportProblems({ unaccepted, unexplained, stale }, record) {
  const ofKind = (kind, side) =>
    unaccepted.filter((finding) => finding.kind === kind && (!side || finding.side === side))
  report('Exports and modules that lost every caller:', ofKind('callers'))
  report('Changed functions the merge gave a second copy:', ofKind('definition'))
  report(
    'Fork code the merge dropped (line numbers are from the fork side):',
    ofKind('lines', 'fork')
  )
  report(
    'Upstream code the merge dropped (line numbers are from the upstream side):',
    ofKind('lines', 'upstream')
  )
  report(`Listed in ${record} without a reason:`, unexplained)
  report(`Listed in ${record}, but not lost any more; remove these entries:`, stale)
}

function checkSync(root, env, options) {
  const checkoutGit = createGit(root)
  const checkout = currentHead(checkoutGit, env)
  const prefix = syncBranchCommit(checkout.branch)
  if (!options.merge && !prefix) {
    console.log('upstream-sync OK — not an upstream sync branch.')
    return 0
  }
  const { git, revisions, dispose } = resolveSyncRevisions(checkoutGit, {
    head: options.head ?? options.merge ?? checkout.commit,
    merge: options.merge,
    prefix,
    env
  })
  let findings
  try {
    findings = compareSyncTrees(git, revisions)
  } finally {
    dispose()
  }
  const record = recordPath(revisions.upstream)
  const accepted = readAcceptedLosses(root, revisions.upstream)
  if (options.draft) {
    writeAcceptedDraft(root, revisions.upstream, findings, accepted)
    console.log(`Wrote ${findings.length} entries to ${record}. Each one needs a reason.`)
    return 0
  }
  const problems = applyAcceptedLosses(findings, accepted)
  const { unaccepted, unexplained, stale } = problems
  if (unaccepted.length + unexplained.length + stale.length === 0) {
    console.log(`upstream-sync OK — ${findings.length} losses, each accepted with a reason.`)
    return 0
  }
  reportProblems(problems, record)
  console.error(
    `\n::error::Upstream sync ${revisions.upstream.slice(0, 12)}: ${unaccepted.length} losses to review, ` +
      `${unexplained.length} without a reason, ${stale.length} stale entries.`
  )
  console.error('Restore what the merge dropped by mistake. If a loss is intended, list it with')
  console.error(`  node ${SCRIPT} --draft`)
  console.error(`then write the reason in ${record}.`)
  return 1
}

export function main(argv = process.argv.slice(2), root = process.cwd(), env = process.env) {
  const { values: options } = parseArgs({
    args: argv,
    options: {
      merge: { type: 'string' },
      head: { type: 'string' },
      draft: { type: 'boolean', default: false }
    }
  })
  return checkSync(root, env, options)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
