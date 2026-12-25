import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createGit } from './git-tree-snapshot.mjs'

// The same name the sync instructions and the cross-version-wire job use.
const SYNC_BRANCH = /^sync\/upstream-([0-9a-f]{4,40})$/

function text(output) {
  return output.toString().trim()
}

/** The upstream commit a sync branch is named after, or null on any other branch. */
export function syncBranchCommit(branch) {
  return SYNC_BRANCH.exec(branch)?.[1] ?? null
}

/** The branch and commit under check: the pull request's own head in CI, not its merge with main. */
export function currentHead(git, env) {
  if (env.GITHUB_HEAD_REF && env.GITHUB_EVENT_PATH) {
    const { pull_request: pull } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    return { branch: env.GITHUB_HEAD_REF, commit: pull.head.sha }
  }
  return {
    branch: text(git(['branch', '--show-current'])),
    commit: text(git(['rev-parse', 'HEAD']))
  }
}

/** Newest merge on `head`'s first-parent history that brought in an upstream commit named `prefix`. */
function findSyncMerge(git, head, prefix) {
  const merges = text(
    git(['log', '--first-parent', '--merges', '--format=%H %P', '--max-count=200', head])
  )
  const match = merges
    .split('\n')
    .map((line) => line.split(' '))
    .find(([, , upstream]) => upstream?.startsWith(prefix))
  if (!match) {
    throw new Error(
      `No merge of upstream ${prefix} on the first-parent history of ${head}. Merge it as the README describes.`
    )
  }
  return match[0]
}

function readRevisions(git, merge, result) {
  const [fork, upstream, extra] = text(git(['show', '-s', '--format=%P', merge])).split(' ')
  if (!upstream || extra) {
    throw new Error(`${merge} is not a merge of two commits.`)
  }
  return { base: text(git(['merge-base', fork, upstream])), fork, upstream, result }
}

/**
 * A shallow clone has neither the merge base nor the parents' files. Fetch them into temporary
 * repositories, because other checks are reading the checkout at the same time.
 */
function fetchRevisions(repository, head, findMerge) {
  const directory = mkdtempSync(path.join(tmpdir(), 'orca-upstream-sync-'))
  function fetchInto(name, options, commits) {
    const git = createGit(directory)
    const gitDirectory = path.join(directory, name)
    git(['init', '--quiet', '--bare', gitDirectory])
    const bareGit = createGit(gitDirectory)
    bareGit(['fetch', '--quiet', '--no-tags', ...options, repository, ...commits])
    return bareGit
  }
  const dispose = () => rmSync(directory, { recursive: true, force: true })
  try {
    const history = fetchInto('history', ['--filter=tree:0'], [head])
    const revisions = readRevisions(history, findMerge(history), head)
    const snapshots = fetchInto('snapshots', ['--depth=1'], [...new Set(Object.values(revisions))])
    return { git: snapshots, revisions, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}

/**
 * The four commits to compare, and the repository that holds their files. `merge` picks a past sync;
 * otherwise it is the one the sync branch at `head` is named after.
 */
export function resolveSyncRevisions(git, { head, merge, prefix, env }) {
  const findMerge = (repositoryGit) => merge ?? findSyncMerge(repositoryGit, head, prefix)
  if (text(git(['rev-parse', '--is-shallow-repository'])) === 'true') {
    const repository = env.GITHUB_REPOSITORY
      ? `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}.git`
      : text(git(['remote', 'get-url', 'origin']))
    return fetchRevisions(repository, head, findMerge)
  }
  return { git, revisions: readRevisions(git, findMerge(git), head), dispose: () => {} }
}
