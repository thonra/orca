// `function name(`, `const name = (`, `name: (args) =>` and `name(args) {`, with their indentation.
const DEFINITION =
  /^([ \t]*)(?:export\s+)?(?:default\s+)?(?:(?:public|protected|private|static|override)\s+)*(?:async\s+)?(?:function\*?\s+([\w$]+)\s*[(<]|(?:const|let)\s+([\w$]+)[^=\n]*=\s*(?:async\s*)?(?:<[^>\n]*>)?\(|([\w$]+):\s*(?:async\s*)?(?:<[^>\n]*>)?\((?:[^\n]*=>|[^\n]*,\s*$|\s*$)|([\w$]+)\([^\n]*\)[^\n;]*\{\s*$)/gm
// Shorter or more widely reused names (`close`, `render`) are unrelated functions, not second copies.
const SHORTEST_NAME = 6
const MOST_DEFINITIONS = 3
const NOT_A_NAME = /^(?:switch|return|function|constructor)$/

function definitionsIn(text) {
  return [...text.matchAll(DEFINITION)]
    .map((match) => ({
      name: match[2] ?? match[3] ?? match[4] ?? match[5],
      indent: match[1].length,
      start: match.index
    }))
    .filter(({ name }) => name.length >= SHORTEST_NAME && !NOT_A_NAME.test(name))
}

export function definedNames(text) {
  return new Set(definitionsIn(text).map(({ name }) => name))
}

/** The definition with its body: every following line indented deeper than it. */
function definitionBody(text, name) {
  const definition = definitionsIn(text ?? '').find((candidate) => candidate.name === name)
  if (!definition) {
    return null
  }
  const [head, ...rest] = text.slice(definition.start).split('\n')
  const end = rest.findIndex((line) => line.trim() !== '' && line.search(/\S/) <= definition.indent)
  return [head, ...(end === -1 ? rest : rest.slice(0, end))].map((line) => line.trim()).join('\n')
}

/** `src/main`, `src/renderer`, `mobile/src`: code that cannot call into another area needs its own copy. */
function areaOf(file) {
  return file.split('/', 2).join('/')
}

function canReplace(file, replacement) {
  const areas = [areaOf(file), areaOf(replacement)]
  return areas[0] === areas[1] || areas.includes('src/shared')
}

function filesByName(namesByFile) {
  const files = new Map()
  for (const [file, names] of namesByFile) {
    for (const name of names) {
      files.set(name, (files.get(name) ?? new Set()).add(file))
    }
  }
  return files
}

export function isDefinitionChanged(name, before, after) {
  return definitionBody(before, name) !== definitionBody(after, name)
}

/**
 * Functions defined in `file` on both sides that the other side now also defines in `replacement`.
 * Both copies survive the merge, so no line is lost; but if `side` changed its copy, callers may reach
 * the one without the change. `names` maps each tree to the names every file defines.
 */
export function findSecondDefinitions(names) {
  const files = Object.fromEntries(
    Object.entries(names).map(([tree, namesByFile]) => [tree, filesByName(namesByFile)])
  )
  const definedIn = (tree, name) => files[tree].get(name) ?? new Set()
  return [
    ['fork', 'upstream'],
    ['upstream', 'fork']
  ].flatMap(([side, other]) =>
    [...files[other]].flatMap(([name, otherFiles]) => {
      const before = definedIn('base', name)
      const copies = [...otherFiles].filter(
        (file) =>
          !before.has(file) &&
          !definedIn(side, name).has(file) &&
          definedIn('result', name).has(file)
      )
      if (copies.length === 0 || before.size > MOST_DEFINITIONS) {
        return []
      }
      return [...before]
        .filter((file) => definedIn(side, name).has(file) && definedIn('result', name).has(file))
        .flatMap((file) => {
          const replacement = copies.find((copy) => canReplace(file, copy))
          return replacement ? [{ side, file, name, replacement }] : []
        })
    })
  )
}
