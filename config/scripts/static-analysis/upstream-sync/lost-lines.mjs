const COMPARED_FILE =
  /\.(?:[cm]?[jt]sx?|css|html|json|kt|md|patch|plist|ps1|py|rs|sh|sql|swift|toml|txt|ya?ml)$/
const GENERATED_FILE = /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|Cargo\.lock)$|-baseline\.txt$/
const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/
const HASH_COMMENT_FILE = /\.(?:py|sh|toml|ya?ml|ps1)$/
const TOKEN = /[\p{L}\p{N}_$]+/gu
const KEYWORDS = new Set(
  (
    'as async await boolean case catch class const default export extends false for from function ' +
    'if import in let new null number of readonly return string this throw true try type typeof ' +
    'undefined unknown void 0 1'
  ).split(' ')
)
// Closer than this, two lost lines belong to one change and get one review.
const HUNK_GAP = 10
const REWRITTEN_SHARE = 0.6

export function isComparedFile(path) {
  return COMPARED_FILE.test(path) && !GENERATED_FILE.test(path)
}

/** Lines without indentation, or the trailing comma an item gains when another follows it. */
export function normalizedLines(text) {
  return (text ?? '').split('\n').map((line) => line.trim().replace(/\s+/g, ' ').replace(/,$/, ''))
}

function tokensOf(text) {
  return (text ?? '').match(TOKEN) ?? []
}

function countTokens(text) {
  const counts = new Map()
  for (const token of tokensOf(text)) {
    counts.set(token, (counts.get(token) ?? 0) + 1)
  }
  return counts
}

function isComment(line, path) {
  if (SCRIPT_FILE.test(path) || path.endsWith('.css')) {
    return /^(?:\/\/|\/\*|\*|\{\/\*)/.test(line)
  }
  return HASH_COMMENT_FILE.test(path) && line.startsWith('#')
}

/** Lines that carry behavior, as `{ line, text }`: no imports, re-exports, comments or bare punctuation. */
function meaningfulLines(source, path) {
  const lines = []
  let insideImport = false
  normalizedLines(source).forEach((text, index) => {
    if (SCRIPT_FILE.test(path)) {
      insideImport ||= /^(?:import\b(?!\s*[(.])|export (?:type )?(?:\{[^}]*$|.*\bfrom ['"]))/.test(
        text
      )
      if (insideImport) {
        insideImport = !/['"];?$|^\}$/.test(text)
        return
      }
    }
    if (text.length > 3 && tokensOf(text).length > 0 && !isComment(text, path)) {
      lines.push({ line: index + 1, text })
    }
  })
  return lines
}

/**
 * Names in a line that the merged file is short of. A three-way merge keeps what each side added, so the
 * result should hold base + this side's additions + the other side's; a rewrite around the same names does.
 */
function createMissingNameFinder({ base, side, other, result }) {
  const [inBase, inSide, inOther, inResult] = [base, side, other, result].map(countTokens)
  return (text) =>
    [...new Set(tokensOf(text))].filter((token) => {
      const before = inBase.get(token) ?? 0
      const added = (inSide.get(token) ?? 0) - before
      const addedByOther = other === undefined ? 0 : (inOther.get(token) ?? 0) - before
      // The other side retired this name everywhere, so a rewrite without it is expected.
      const retired = before > 0 && before + addedByOther === 0
      return (
        !KEYWORDS.has(token) &&
        added > 0 &&
        !retired &&
        (inResult.get(token) ?? 0) < before + added + addedByOther
      )
    })
}

/** Lines `side` added to a file whose exact text the merged file (undefined when gone) does not have. */
export function lostLinesInFile({ path, base, side, result }) {
  const known = new Set([...normalizedLines(base), ...normalizedLines(result)])
  return meaningfulLines(side, path).filter(({ text }) => !known.has(text))
}

function groupIntoHunks(lines) {
  const hunks = []
  for (const line of lines) {
    const previous = hunks.at(-1)
    if (previous && line.line - previous.at(-1).line <= HUNK_GAP) {
      previous.push(line)
    } else {
      hunks.push([line])
    }
  }
  return hunks
}

/** Whether the merge itself wrote a line much like `text`, which none of its inputs has. */
function createRewriteMatcher({ base, side, other, result }) {
  const inputs = new Set([base, side, other].flatMap(normalizedLines))
  const written = normalizedLines(result)
    .filter((line) => !inputs.has(line))
    .map((line) => new Set(tokensOf(line)))
  return (text) => {
    const tokens = [...new Set(tokensOf(text))]
    return written.some(
      (line) => tokens.filter((token) => line.has(token)).length >= REWRITTEN_SHARE * tokens.length
    )
  }
}

/** Whether the merge kept a base line that `side` changed only in its operators, such as `&&` to `||`. */
function createRevertedOperatorMatcher({ base, result }) {
  const names = (line) => tokensOf(line).join(' ')
  const merged = new Set(normalizedLines(result))
  const kept = new Set(
    normalizedLines(base)
      .filter((line) => merged.has(line))
      .map(names)
  )
  return (text) => tokensOf(text).length > 1 && kept.has(names(text))
}

/**
 * The changes in `lines` worth a person's review, each a run of nearby lines. Rewrapped lines and lines the
 * other side extended still have all their names, so they drop out here.
 */
export function lostHunksInFile(lines, { base, side, other, result }) {
  if (result === undefined) {
    return lines.length > 0 ? [lines] : []
  }
  const missingNames = createMissingNameFinder({ base, side, other, result })
  const isRewritten = createRewriteMatcher({ base, side, other, result })
  const isRevertedOperator = createRevertedOperatorMatcher({ base, result })
  const inBase = new Set(tokensOf(base))
  return groupIntoHunks(lines).filter((hunk) => {
    const missing = hunk.flatMap(({ text }) => missingNames(text))
    const lostNewName = missing.some((name) => !inBase.has(name))
    return (
      lostNewName ||
      hunk.some(({ text }) => isRevertedOperator(text)) ||
      (missing.length > 0 && !hunk.every(({ text }) => isRewritten(text)))
    )
  })
}
