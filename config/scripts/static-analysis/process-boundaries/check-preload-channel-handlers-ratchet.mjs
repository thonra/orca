import process from 'node:process'
import { pathToFileURL } from 'node:url'
import ts from 'typescript-api'
import { literalString, unwrap } from '../module-requests/static-module-specifiers.mjs'
import {
  isProductTypeScriptPath,
  readTrackedSources,
  runStrictCheck
} from '../ratchet-baseline/ratchet-baseline.mjs'

// A preload call with no main-process handler type-checks and passes mocked tests, then rejects in the app.

const PRELOAD_ROOT = 'src/preload/'
const MAIN_ROOT = 'src/main/'
const SCAN_ROOTS = ['src/preload', 'src/main', 'src/shared']
const REQUEST_METHOD = /^(?:invoke|send|sendSync|postMessage)$/
// sendPty(channel) and invokePty(channel) forward their first argument to ipcRenderer.
const REQUEST_WRAPPER = /^(?:send|invoke)[A-Z]\w*$/
const CHANNEL_NAME = /^[\w-]+:[\w:.-]+$/
const REGISTERS = /^(?:on(?:[A-Z]\w*)?|once|handle\w*|register\w*|add\w*Listener|\w+Handler)$/
// Removal is not registration, and a lazy group only names channels its loader must still handle.
const NEVER_REGISTERS = /^(?:remove|registerLazy|clear)/

const COMPARISONS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken
])
const QUOTED_CHANNEL = /(['"`])([\w-]+:[\w:.-]+)\1/g
const TEMPLATE_PREFIX = /`([\w-]+:)\$\{/g

function calleeName(call) {
  const callee = unwrap(call.expression)
  return ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : ''
}

function addTo(map, key, value) {
  map.set(key, (map.get(key) ?? new Set()).add(value))
}

function objectStrings(node) {
  node = unwrap(node)
  return ts.isObjectLiteralExpression(node)
    ? node.properties.flatMap((property) => {
        const value = ts.isPropertyAssignment(property) ? literalString(property.initializer) : null
        return value !== null &&
          (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))
          ? [[property.name.text, value]]
          : []
      })
    : []
}

/** Every `const NAME = 'x'` and `const NAMES = { key: 'x' }`, as `NAME` and `NAMES.key`. */
function stringConstants(source) {
  const constants = new Map()
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const value = literalString(node.initializer)
      if (value !== null) {
        addTo(constants, node.name.text, value)
      }
      for (const [key, text] of objectStrings(node.initializer)) {
        addTo(constants, `${node.name.text}.${key}`, text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return constants
}

/** Follows `const { open } = CHANNELS` and `const channels = CHANNELS` to the names they stand for. */
function addAliases(source, local, shared) {
  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      ts.isIdentifier(node.initializer) &&
      ts.isIdentifier(node.name)
    ) {
      const members = `${node.initializer.text}.`
      for (const [key, values] of [...shared, ...local]) {
        if (key.startsWith(members)) {
          local.set(`${node.name.text}.${key.slice(members.length)}`, values)
        }
      }
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer)
    ) {
      for (const { name, propertyName } of node.name.elements) {
        const key = `${node.initializer.text}.${(propertyName ?? name).getText(source)}`
        const values = local.get(key) ?? shared.get(key)
        if (values && ts.isIdentifier(name)) {
          values.forEach((value) => addTo(local, name.text, value))
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}

function isNamed(node, name) {
  return ts.isIdentifier(node) && node.text === name
}

/** Whether a table entry's value may be a function; `{ 'ui:get': 'read' }` only describes a channel. */
function canBeHandler(node) {
  const value = unwrap(node)
  return (
    ts.isArrowFunction(value) ||
    ts.isFunctionExpression(value) ||
    ts.isIdentifier(value) ||
    ts.isPropertyAccessExpression(value) ||
    ts.isCallExpression(value)
  )
}

function constantKey(node) {
  if (ts.isIdentifier(node)) {
    return node.text
  }
  return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
    ? `${node.expression.text}.${node.name.text}`
    : null
}

/** The channels an expression can name; empty when only running the code could tell. */
function channelsOf(node, local, shared) {
  node = unwrap(node)
  if (!node) {
    return []
  }
  const literal = literalString(node)
  if (literal !== null) {
    return [literal]
  }
  if (ts.isConditionalExpression(node)) {
    return [node.whenTrue, node.whenFalse].flatMap((branch) => channelsOf(branch, local, shared))
  }
  const key = constantKey(node)
  return key === null ? [] : [...(local.get(key) ?? shared.get(key) ?? [])]
}

/** Registered names; `git:${method}` counts only for suffixes the same file spells out. */
function registeredChannels(source, local, shared) {
  const channels = new Set()
  const literals = new Set()
  const prefixes = new Set()
  // Guest pages reach main through one 'ipc-message' event whose listener compares the channel.
  const listensForGuestMessages = source.text.includes("'ipc-message'")
  function add(node) {
    channelsOf(node, local, shared).forEach((channel) => channels.add(channel))
    const value = unwrap(node)
    if (value && ts.isTemplateExpression(value) && value.templateSpans.length === 1) {
      prefixes.add(value.head.text)
    }
  }
  function visit(node) {
    const literal = literalString(node)
    if (literal !== null) {
      literals.add(literal)
    }
    if (ts.isCallExpression(node)) {
      const name = calleeName(node)
      if (REGISTERS.test(name) && !NEVER_REGISTERS.test(name)) {
        for (const argument of node.arguments) {
          const value = unwrap(argument)
          ;(ts.isArrayLiteralExpression(value) ? value.elements : [value]).forEach(add)
        }
      }
    } else if (ts.isBinaryExpression(node) && listensForGuestMessages) {
      if (COMPARISONS.has(node.operatorToken.kind)) {
        add(node.right)
      }
    } else if (ts.isPropertyAssignment(node) && isNamed(node.name, 'replyChannel')) {
      add(node.initializer)
    } else if (ts.isPropertyAssignment(node) && canBeHandler(node.initializer)) {
      add(ts.isComputedPropertyName(node.name) ? node.name.expression : node.name)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  for (const prefix of prefixes) {
    literals.forEach((suffix) => channels.add(`${prefix}${suffix}`))
  }
  return channels
}

function requestedChannels(source, local, shared) {
  const requests = []
  function visit(node) {
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const callee = unwrap(node.expression)
      // The bridge passes ipcRenderer around under other names, so the channel identifies the call.
      const isRequest = ts.isPropertyAccessExpression(callee)
        ? REQUEST_METHOD.test(callee.name.text)
        : ts.isIdentifier(callee) && REQUEST_WRAPPER.test(callee.text)
      if (isRequest) {
        for (const channel of channelsOf(node.arguments[0], local, shared)) {
          if (CHANNEL_NAME.test(channel)) {
            const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
            requests.push({ channel, line: line + 1 })
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return requests
}

function parse(file, text) {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
}

function mentionedChannels(text) {
  return [...text.matchAll(QUOTED_CHANNEL)].map((match) => match[2])
}

/** Exported channel constants, parsing only files that declare a const near a channel-like string. */
function sharedConstants(sources) {
  const shared = new Map()
  for (const [file, text] of sources) {
    if (/^export const \w+(?::[^=]+)? =/m.test(text) && mentionedChannels(text).length > 0) {
      for (const [name, values] of stringConstants(parse(file, text))) {
        values.forEach((value) => addTo(shared, name, value))
      }
    }
  }
  return shared
}

function preloadRequests(sources, shared) {
  return [...sources].flatMap(([file, text]) => {
    if (!file.startsWith(PRELOAD_ROOT) || !/\b(?:send|invoke|postMessage)/.test(text)) {
      return []
    }
    const source = parse(file, text)
    const local = stringConstants(source)
    addAliases(source, local, shared)
    return requestedChannels(source, local, shared).map((request) => ({ file, ...request }))
  })
}

/** Whether a main file could register one of `channels`, by literal, constant or template. */
function mayRegister(text, channels, constantNames) {
  return (
    mentionedChannels(text).some((channel) => channels.has(channel)) ||
    [...text.matchAll(TEMPLATE_PREFIX)].some((match) =>
      [...channels].some((channel) => channel.startsWith(match[1]))
    ) ||
    (text.match(/\b[A-Z][A-Z0-9_]{3,}\b|\b\w*Channels?\b/g) ?? []).some((name) =>
      constantNames.has(name)
    )
  )
}

/** Preload requests, as `{ file, line, channel }`, that nothing under src/main registers. */
export function findUnhandledPreloadChannels(sources) {
  const shared = sharedConstants(sources)
  const requests = preloadRequests(sources, shared)
  const channels = new Set(requests.map((request) => request.channel))
  const constantNames = new Set(
    [...shared]
      .filter(([, values]) => [...values].some((value) => channels.has(value)))
      .map(([name]) => name.split('.')[0])
  )
  const registered = new Set()
  for (const [file, text] of sources) {
    if (file.startsWith(MAIN_ROOT) && mayRegister(text, channels, constantNames)) {
      const source = parse(file, text)
      const local = stringConstants(source)
      addAliases(source, local, shared)
      registeredChannels(source, local, shared).forEach((channel) => registered.add(channel))
    }
  }
  return requests.filter(({ channel }) => !registered.has(channel))
}

export function main(root = process.cwd()) {
  const sources = readTrackedSources(root, SCAN_ROOTS, isProductTypeScriptPath)
  return runStrictCheck({
    name: 'preload-channel-handlers',
    violations: findUnhandledPreloadChannels(sources).map(
      ({ file, line, channel }) =>
        `${file}:${line}: '${channel}' has no handler registered under src/main`
    ),
    fix: [
      'Register the channel with ipcMain.handle or ipcMain.on in src/main, or delete the preload call.',
      'After an upstream sync this usually means the merge dropped the handler: restore it.'
    ]
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
