import { readBlobs, readTree } from './git-tree-snapshot.mjs'
import { findLostCallers, isCallerSource, readModuleLinks } from './lost-callers.mjs'
import { isComparedFile, lostHunksInFile, lostLinesInFile, normalizedLines } from './lost-lines.mjs'
import {
  definedNames,
  findSecondDefinitions,
  isDefinitionChanged
} from './replaced-definitions.mjs'

const OTHER_SIDE = { fork: 'upstream', upstream: 'fork' }
// Below this many shared lines, a file only happens to resemble the missing one.
const MOVED_FILE_LINES = 5
const DISTINCTIVE_LINE_LENGTH = 12

function readTexts(git, trees, files) {
  const oids = files.flatMap((file) => Object.values(trees).map((tree) => tree.get(file)))
  const texts = new Map(readBlobs(git, oids.filter(Boolean)))
  return (tree, file) => texts.get(trees[tree].get(file))
}

/** Files one side changed whose content did not reach the merged tree as that side left it. */
function filesToCompare(trees, side) {
  return [...trees[side]]
    .filter(
      ([file, oid]) =>
        isComparedFile(file) && trees.base.get(file) !== oid && trees.result.get(file) !== oid
    )
    .map(([file]) => file)
}

/** One pass over the merged and base trees: which lines exist somewhere, and where missing files went. */
function scanTrees(git, trees, { lines, missingFiles }) {
  const found = new Set()
  const sharedLines = new Map(missingFiles.map(({ key }) => [key, new Map()]))
  const ownersOfLine = new Map()
  for (const { key, text } of missingFiles) {
    for (const line of new Set(normalizedLines(text))) {
      if (line.length > DISTINCTIVE_LINE_LENGTH) {
        ownersOfLine.set(line, [...(ownersOfLine.get(line) ?? []), key])
      }
    }
  }
  const oids = [...trees.result, ...trees.base]
    .filter(([file]) => isComparedFile(file))
    .map(([, oid]) => oid)
  for (const [oid, text] of readBlobs(git, oids)) {
    for (const line of new Set(normalizedLines(text))) {
      if (lines.has(line)) {
        found.add(line)
      }
      for (const key of ownersOfLine.get(line) ?? []) {
        const counts = sharedLines.get(key)
        counts.set(oid, (counts.get(oid) ?? 0) + 1)
      }
    }
  }
  return { found, sharedLines }
}

/** The merged file that took over a missing one: new to that side and sharing the most lines with it. */
function movedTo(trees, side, sharedLines) {
  let best = { file: null, shared: MOVED_FILE_LINES - 1 }
  for (const [file, oid] of trees.result) {
    const shared = trees[side].has(file) ? 0 : (sharedLines.get(oid) ?? 0)
    if (shared > best.shared) {
      best = { file, shared }
    }
  }
  return best.file
}

function compareLines(git, trees) {
  const candidates = ['fork', 'upstream'].flatMap((side) => {
    const files = filesToCompare(trees, side)
    const readText = readTexts(git, trees, files)
    return files.flatMap((file) => {
      const versions = {
        path: file,
        base: readText('base', file),
        side: readText(side, file),
        other: readText(OTHER_SIDE[side], file),
        result: readText('result', file)
      }
      const lines = lostLinesInFile(versions)
      return lines.length > 0 ? [{ side, file, versions, lines }] : []
    })
  })
  const keyOf = ({ side, file }) => `${side}:${file}`
  const { found, sharedLines } = scanTrees(git, trees, {
    lines: new Set(candidates.flatMap(({ lines }) => lines.map(({ text }) => text))),
    missingFiles: candidates
      .filter(({ versions }) => versions.result === undefined)
      .map((candidate) => ({ key: keyOf(candidate), text: candidate.versions.side }))
  })
  return candidates.flatMap((candidate) => {
    const { side, file, versions } = candidate
    let lines = candidate.lines
    let moved = null
    if (versions.result === undefined) {
      moved = movedTo(trees, side, sharedLines.get(keyOf(candidate)))
      if (moved !== null) {
        const [[, text]] = readBlobs(git, [trees.result.get(moved)])
        versions.result = text
        lines = lostLinesInFile(versions)
      }
    }
    return lostHunksInFile(
      lines.filter(({ text }) => !found.has(text)),
      versions
    ).map((hunk) => ({
      kind: 'lines',
      side,
      file,
      line: hunk[0].line,
      lines: hunk.map(({ text }) => text),
      ...(moved === null ? { fileGone: !trees.result.has(file) } : { movedTo: moved })
    }))
  })
}

function compareSymbols(git, trees) {
  const sources = Object.fromEntries(
    Object.entries(trees).map(([name, tree]) => [
      name,
      new Map([...tree].filter(([file]) => isCallerSource(file)))
    ])
  )
  const symbols = new Map()
  const oids = Object.values(sources).flatMap((tree) => [...tree.values()])
  for (const [oid, text] of readBlobs(git, oids)) {
    symbols.set(oid, { links: readModuleLinks(text), names: definedNames(text) })
  }
  const perTree = (field) =>
    Object.fromEntries(
      Object.entries(sources).map(([name, tree]) => [
        name,
        new Map([...tree].map(([file, oid]) => [file, symbols.get(oid)[field]]))
      ])
    )
  const copied = findSecondDefinitions(perTree('names')).filter(
    ({ side, file }) => trees.base.get(file) !== trees[side].get(file)
  )
  const readText = readTexts(
    git,
    trees,
    copied.map(({ file }) => file)
  )
  const replaced = copied.filter(({ side, file, name }) =>
    isDefinitionChanged(name, readText('base', file), readText(side, file))
  )
  return [
    ...findLostCallers(perTree('links')).map((finding) => ({ kind: 'callers', ...finding })),
    ...replaced.map((finding) => ({ kind: 'definition', ...finding }))
  ]
}

/** Everything the merged tree dropped from either side; `revisions` holds the four commits. */
export function compareSyncTrees(git, revisions) {
  const trees = Object.fromEntries(
    ['base', 'fork', 'upstream', 'result'].map((name) => [name, readTree(git, revisions[name])])
  )
  return [...compareSymbols(git, trees), ...compareLines(git, trees)]
}
