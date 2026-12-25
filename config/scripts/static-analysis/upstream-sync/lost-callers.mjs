import path from 'node:path'
import { isProductTypeScriptPath } from '../ratchet-baseline/ratchet-baseline.mjs'

const SCOPE = /^(?:src|mobile\/src|mobile\/app)\//
const TEST_SUPPORT = /\/(?:testing|__tests__|__mocks__)\/|\.bench\.|\.d\.ts$/
const CLAUSE = /\b(?:import|export)\s+(?:type\s+)?([^'"`;]*?)\s*\bfrom\s*['"]([^'"]+)['"]/g
const LOCAL_SPECIFIER = /['"`]((?:\.{1,2}|@|@renderer)\/[^'"`\s$]+)['"`]/g
const EXPORTED_VALUE =
  /^export\s+(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|const|let|class|enum)\s+([\w$]+)/gm
const IDENTIFIER = /[\w$]+/g
const EVERY_NAME = '*'

export function isCallerSource(file) {
  return SCOPE.test(file) && isProductTypeScriptPath(file) && !TEST_SUPPORT.test(file)
}

function clauseNames(clause) {
  if (clause.includes('*')) {
    return [EVERY_NAME]
  }
  const [head, braces = ''] = clause.split('{')
  const names = braces
    .replace('}', '')
    .split(',')
    .map(
      (part) =>
        part
          .trim()
          .replace(/^type\s+/, '')
          .split(/\s+as\s+/)[0]
    )
    .filter(Boolean)
  return /[\w$]/.test(head) ? ['default', ...names] : names
}

/** The values a file exports, and the names it takes from each local module it mentions. */
export function readModuleLinks(text) {
  const uses = new Map()
  const outsideClauses = text.replace(CLAUSE, (_match, clause, specifier) => {
    uses.set(specifier, new Set([...(uses.get(specifier) ?? []), ...clauseNames(clause)]))
    return ''
  })
  // import(), lazy(), new URL(): any name in the file may come from the module.
  const loaded = [...outsideClauses.matchAll(LOCAL_SPECIFIER)].map((match) => match[1])
  if (loaded.length > 0) {
    const words = new Set(outsideClauses.match(IDENTIFIER)).add('default')
    for (const specifier of loaded) {
      uses.set(specifier, new Set([...(uses.get(specifier) ?? []), ...words]))
    }
  }
  return { exports: [...text.matchAll(EXPORTED_VALUE)].map((match) => match[1]), uses }
}

function resolveModule(specifier, importer, files) {
  const alias = /^@(?:renderer)?\/(.*)$/.exec(specifier)
  if (!alias && !specifier.startsWith('.')) {
    return null
  }
  const aliasRoot = importer.startsWith('mobile/') ? 'mobile/src' : 'src/renderer/src'
  const target = alias
    ? path.posix.join(aliasRoot, alias[1])
    : path.posix.join(path.posix.dirname(importer), specifier)
  return (
    [target, `${target}.ts`, `${target}.tsx`, `${target}/index.ts`, `${target}/index.tsx`].find(
      (candidate) => files.has(candidate)
    ) ?? null
  )
}

/** Answers which files take `name` (or, for null, anything) from a module, given each file's links. */
export function createCallerLookup(linksByFile) {
  const importers = new Map()
  for (const [file, { uses }] of linksByFile) {
    for (const [specifier, names] of uses) {
      const target = resolveModule(specifier, file, linksByFile)
      if (target !== null && target !== file) {
        const byFile = importers.get(target) ?? new Map()
        byFile.set(file, new Set([...(byFile.get(file) ?? []), ...names]))
        importers.set(target, byFile)
      }
    }
  }
  return (module, name) =>
    new Set(
      [...(importers.get(module) ?? [])]
        .filter(([, names]) => name === null || names.has(name) || names.has(EVERY_NAME))
        .map(([file]) => file)
    )
}

/** The callers a three-way merge would have kept, and the side they come from. */
function expectedCallers(callersIn, module, name) {
  const [base, fork, upstream] = [callersIn.base, callersIn.fork, callersIn.upstream].map(
    (callers) => callers(module, name)
  )
  const added = (side) => [...side].filter((file) => !base.has(file))
  if (added(fork).length > 0) {
    return { side: 'fork', callers: added(fork) }
  }
  if (added(upstream).length > 0) {
    return { side: 'upstream', callers: added(upstream) }
  }
  return { side: 'both', callers: [...fork].filter((file) => upstream.has(file)) }
}

/** Merged modules (`name` null) and exports that no product file uses, though a clean merge would. */
export function findLostCallers(links) {
  const callersIn = Object.fromEntries(
    Object.entries(links).map(([tree, linksByFile]) => [tree, createCallerLookup(linksByFile)])
  )
  function lost(file, name) {
    if (callersIn.result(file, name).size > 0) {
      return []
    }
    const { side, callers } = expectedCallers(callersIn, file, name)
    return callers.length > 0 ? [{ side, file, name, callers }] : []
  }
  return [...links.result].flatMap(([file, { exports }]) => {
    const wholeModule = lost(file, null)
    return wholeModule.length > 0 ? wholeModule : exports.flatMap((name) => lost(file, name))
  })
}
