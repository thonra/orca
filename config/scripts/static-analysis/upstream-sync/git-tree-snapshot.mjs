import { spawnSync } from 'node:child_process'

const MAX_BUFFER = 2 ** 31 - 1
const BLOBS_PER_READ = 4000

export function createGit(root, env = process.env) {
  return function git(args, input) {
    const result = spawnSync('git', args, { cwd: root, env, input, maxBuffer: MAX_BUFFER })
    if (result.error || result.status !== 0) {
      throw new Error(
        `git ${args[0]} failed: ${result.error?.message ?? result.stderr.toString().trim()}`
      )
    }
    return result.stdout
  }
}

/** Path to blob id for every regular file in a commit, without checking it out. */
export function readTree(git, commit) {
  const files = new Map()
  for (const entry of git(['ls-tree', '-r', '-z', commit]).toString().split('\0')) {
    const [mode, type, oid] = entry.slice(0, entry.indexOf('\t')).split(' ')
    if (type === 'blob' && mode !== '120000') {
      files.set(entry.slice(entry.indexOf('\t') + 1), oid)
    }
  }
  return files
}

/** Yields `[oid, text]` once per distinct blob, a batch at a time so a whole tree never sits in memory. */
export function* readBlobs(git, oids) {
  const distinct = [...new Set(oids)]
  for (let start = 0; start < distinct.length; start += BLOBS_PER_READ) {
    const batch = distinct.slice(start, start + BLOBS_PER_READ)
    const output = git(['cat-file', '--batch', '--buffer'], `${batch.join('\n')}\n`)
    let offset = 0
    while (offset < output.length) {
      const headerEnd = output.indexOf(10, offset)
      const [oid, type, size] = output.toString('latin1', offset, headerEnd).split(' ')
      if (type !== 'blob') {
        throw new Error(`git cat-file could not read ${oid}: ${type}`)
      }
      const bodyEnd = headerEnd + 1 + Number(size)
      yield [oid, output.toString('utf8', headerEnd + 1, bodyEnd)]
      offset = bodyEnd + 1
    }
  }
}
