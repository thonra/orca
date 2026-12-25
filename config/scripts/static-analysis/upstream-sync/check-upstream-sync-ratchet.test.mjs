import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyAcceptedLosses } from './accepted-losses.mjs'
import { main } from './check-upstream-sync-ratchet.mjs'
import { compareSyncTrees } from './compare-sync-trees.mjs'
import { createGit } from './git-tree-snapshot.mjs'

const BASE = {
  'src/renderer/src/page.tsx': `import { loadRows } from './rows'
export function Page() {
  const rows = loadRows()
  return rows
}
`,
  'src/renderer/src/rows.ts': 'export const loadRows = (options) => [options]\n',
  'src/renderer/src/groups.ts': `export const groupActions = {
  updateGroupName: (id, name) => {
    save(id, name)
  }
}
`,
  'src/renderer/src/slice.ts': 'export const slice = { ...groupActions }\n',
  'src/main/launch.ts': `export function launch(env) {
  return spawnServer(env)
}
`,
  'src/main/card.ts': 'export const card = (props) => draw(props)\n',
  'src/main/session.ts': 'export const session = (profile) => open(profile)\n',
  'src/main/moving.ts': 'export const moving = () => 0\n',
  'src/main/ready.ts': 'export const ready = (left, right) => left.ready && right.ready\n',
  'src/main/dialog.ts': `import { band } from './band'
export const dialog = () => band()
`,
  'src/main/band.ts': 'export const band = () => 1\n'
}

const FORK = {
  'src/renderer/src/page.tsx': `import { loadRows } from './rows'
import { showForkSection } from './fork-section'
export function Page() {
  const rows = loadRows()
  showForkSection(rows)
  return rows
}
`,
  'src/renderer/src/fork-section.ts': 'export function showForkSection(rows) {\n  draw(rows)\n}\n',
  'src/renderer/src/groups.ts': `export const groupActions = {
  updateGroupName: (id, name) => {
    save(id, name, { throwOnError: true })
  }
}
`,
  'src/main/session.ts': `export const session = (profile) => open(profile)
export const resume = (profile) => openForkSession(profile, { resume: true, quiet: false })
`,
  'src/main/moving.ts': `export const moving = () => 0
export const forkClock = () => readForkClock()
`,
  'src/main/ready.ts': 'export const ready = (left, right) => left.ready || right.ready\n',
  'src/main/dialog.ts': 'export const dialog = () => 2\n'
}

const UPSTREAM = {
  'src/renderer/src/page.tsx': `import { loadRows } from './rows'
export function Page() {
  const rows = loadRows({ fresh: true })
  return rows
}
`,
  'src/renderer/src/slice.ts': `export const slice = {
  ...groupActions,
  updateGroupName: (id, name) => {
    save(id, name)
  }
}
`,
  'src/main/launch.ts': `import { withRelaunchTarget } from './relaunch'
export function launch(env) {
  return spawnServer(withRelaunchTarget(env))
}
`,
  'src/main/relaunch.ts': 'export const withRelaunchTarget = (env) => ({ ...env })\n',
  'src/main/card.ts': `export const card = (props) => {
  const isVm = Boolean(props.recipeId)
  const key = [
    props.projectId,
    props.recipeId
  ].join()
  return draw(props, isVm, key)
}
`,
  'src/main/dialog.ts': null,
  'src/main/band.ts': null,
  'src/main/dialogs/dialog.ts': BASE['src/main/dialog.ts'],
  'src/main/dialogs/band.ts': BASE['src/main/band.ts']
}

// Took upstream's page and the fork's launch, dropped a second use of recipeId, rewrapped one fork line
// and moved another. The dialog follows upstream's move and stays without the band the fork removed.
const MERGED = {
  ...FORK,
  ...UPSTREAM,
  'src/main/launch.ts': BASE['src/main/launch.ts'],
  'src/main/card.ts': `export const card = (props) => {
  const isVm = Boolean(props.recipeId)
  const key = [
    props.projectId
  ].join()
  return draw(props, isVm, key)
}
`,
  'src/main/session.ts': `export const session = (profile) => open(profile)
export const resume = (profile) =>
  openForkSession(profile, {
    resume: true,
    quiet: false
  })
`,
  'src/main/moving.ts': BASE['src/main/moving.ts'],
  'src/main/ready.ts': BASE['src/main/ready.ts'],
  'src/main/clock.ts': 'export const forkClock = () => readForkClock()\n',
  'src/main/dialogs/dialog.ts': FORK['src/main/dialog.ts']
}

let directory
let origin
let revisions

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
    cwd,
    encoding: 'utf8'
  }).trim()
}

function commit(files, message) {
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(origin, file)
    if (text === null) {
      rmSync(target, { force: true })
      continue
    }
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
  git(origin, 'add', '-A')
  git(origin, 'commit', '--quiet', '--no-verify', '-m', message)
  return git(origin, 'rev-parse', 'HEAD')
}

beforeAll(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'orca-sync-check-test-'))
  origin = path.join(directory, 'origin.git')
  git(directory, 'init', '--quiet', '-b', 'main', origin)
  git(origin, 'config', 'uploadpack.allowFilter', 'true')
  git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  const base = commit(BASE, 'base')
  git(origin, 'checkout', '--quiet', '-b', 'upstream')
  const upstream = commit(UPSTREAM, 'upstream work')
  git(origin, 'checkout', '--quiet', 'main')
  const fork = commit(FORK, 'fork work')
  git(origin, 'checkout', '--quiet', '-b', `sync/upstream-${upstream.slice(0, 12)}`)
  git(origin, 'merge', '--quiet', '--no-commit', '--no-ff', '-X', 'theirs', 'upstream')
  const result = commit(MERGED, 'sync')
  revisions = { base, fork, upstream, result }
})

afterAll(() => rmSync(directory, { recursive: true, force: true }))

/** Runs the check quietly and returns its exit code and what it printed. */
function check(root, args = [], env = {}) {
  const output = []
  const record = (text) => output.push(text)
  const spies = ['log', 'error'].map((method) =>
    vi.spyOn(console, method).mockImplementation(record)
  )
  try {
    return { code: main(args, root, env), output: output.join('\n') }
  } finally {
    spies.forEach((spy) => spy.mockRestore())
  }
}

describe('upstream sync losses', () => {
  it('reports what either side lost, and nothing that was moved or rewrapped', () => {
    const findings = compareSyncTrees(createGit(origin), revisions)
    expect(
      findings.map(({ kind, side, file, name, lines }) => [kind, side, file, name ?? lines ?? null])
    ).toEqual([
      ['callers', 'upstream', 'src/main/relaunch.ts', null],
      ['callers', 'fork', 'src/renderer/src/fork-section.ts', null],
      ['definition', 'fork', 'src/renderer/src/groups.ts', 'updateGroupName'],
      [
        'lines',
        'fork',
        'src/main/ready.ts',
        ['export const ready = (left, right) => left.ready || right.ready']
      ],
      ['lines', 'fork', 'src/renderer/src/page.tsx', ['showForkSection(rows)']],
      ['lines', 'upstream', 'src/main/card.ts', ['props.recipeId']],
      ['lines', 'upstream', 'src/main/launch.ts', ['return spawnServer(withRelaunchTarget(env))']]
    ])
  })

  it('compares the same commits from a shallow CI checkout and leaves that checkout shallow', () => {
    const checkout = path.join(directory, 'checkout')
    const branch = git(origin, 'branch', '--show-current')
    const url = pathToFileURL(origin).href
    git(directory, 'clone', '--quiet', '--depth=1', '--branch', branch, url, checkout)
    const eventPath = path.join(directory, 'event.json')
    writeFileSync(
      eventPath,
      JSON.stringify({ pull_request: { head: { sha: git(checkout, 'rev-parse', 'HEAD') } } })
    )
    const { code, output } = check(checkout, [], {
      GITHUB_HEAD_REF: branch,
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_SERVER_URL: pathToFileURL(directory).href.replace(/\/$/, ''),
      GITHUB_REPOSITORY: 'origin'
    })
    expect(code).toBe(1)
    expect(output).toContain('7 losses to review, 0 without a reason, 0 stale entries')
    expect(git(checkout, 'rev-list', '--count', 'HEAD')).toBe('1')
  })

  it('passes only while every loss is listed with a reason', () => {
    expect(check(origin, ['--draft']).code).toBe(0)
    expect(check(origin).output).toContain('0 losses to review, 7 without a reason, 0 stale')

    const record = path.join(
      origin,
      'docs/upstream-syncs',
      `${revisions.upstream.slice(0, 12)}.json`
    )
    const draft = JSON.parse(readFileSync(record, 'utf8'))
    draft.accepted.forEach((entry) => (entry.reason = 'Covered by the upstream page.'))
    writeFileSync(record, JSON.stringify(draft))
    expect(check(origin).code).toBe(0)

    const restored = UPSTREAM['src/renderer/src/page.tsx']
      .replace('export', "import { showForkSection } from './fork-section'\nexport")
      .replace('  return', '  showForkSection(rows)\n  return')
    commit({ 'src/renderer/src/page.tsx': restored }, 'restore the section')
    const { code, output } = check(origin)
    expect(code).toBe(1)
    expect(output).toContain('0 losses to review, 0 without a reason, 2 stale entries')
  })

  it('does nothing on other branches', () => {
    git(origin, 'checkout', '--quiet', '-b', 'fix/sidebar')
    expect(check(origin)).toEqual({
      code: 0,
      output: 'upstream-sync OK — not an upstream sync branch.'
    })
  })

  it('lets an entry cover exactly the lines it repeats', () => {
    const loss = { kind: 'lines', side: 'fork', file: 'src/a.ts', line: 4, lines: ['a()', 'b()'] }
    const accept = (lines, reason = 'Not needed.') =>
      applyAcceptedLosses([loss], [{ ...loss, lines, reason }])
    expect(accept(['a()', 'b()'])).toEqual({ unaccepted: [], unexplained: [], stale: [] })
    expect(accept(['a()']).unaccepted).toEqual([loss])
    expect(accept(['a()', 'b()'], ' ').unexplained).toEqual([loss])
  })
})
