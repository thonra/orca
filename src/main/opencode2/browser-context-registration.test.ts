import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { transformSync } from 'esbuild'
import { expect, it, onTestFinished } from 'vitest'
import { writeOpenCodeTuiPlugin } from '../../shared/agent-launch/plugins/opencode/opencode-tui-plugin-install'
import { WORKSPACE_BROWSER_GUIDANCE } from '../../shared/browser/automation/workspace-browser-guidance'
import { ORCA_OPENCODE_PLUGIN_FILE } from '../opencode/status-hooks/overlay-dir-names'
import { getOpenCodePluginSource } from '../opencode/status-hooks/plugin-source/status-plugin-module-source'

type ContextRequest = { system: { type: string; text: string }[] }
type Plugin = { default: { setup: (context: unknown) => Promise<() => Promise<void>> } }

/** Loads the installed plugin the way an Orca terminal's OpenCode 2 does, and records its hooks. */
async function startPlugin(options: { serve: boolean; tuiPlugin: boolean; promptFails?: boolean }) {
  const pluginsDir = mkdtempSync(join(tmpdir(), 'orca-opencode2-context-'))
  onTestFinished(() => rmSync(pluginsDir, { recursive: true, force: true }))
  const source = getOpenCodePluginSource()
  if (options.tuiPlugin) {
    writeOpenCodeTuiPlugin(pluginsDir, ORCA_OPENCODE_PLUGIN_FILE, source)
  }
  const { code } = transformSync(source, {
    format: 'cjs',
    loader: 'ts',
    supported: { 'dynamic-import': false },
    define: {
      'import.meta.url': JSON.stringify(
        pathToFileURL(join(pluginsDir, ORCA_OPENCODE_PLUGIN_FILE)).href
      )
    }
  })
  const plugin: Plugin = runInNewContext(`${code}\nmodule.exports`, {
    module: {},
    require: createRequire(import.meta.url),
    process: {
      env: { ORCA_PANE_KEY: 'tab-1:pane-1', ORCA_WORKTREE_ID: 'wt-1' },
      argv: ['node', 'opencode', ...(options.serve ? ['serve'] : [])],
      pid: 100,
      platform: 'linux'
    },
    console,
    Buffer,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  })
  const registered: string[] = []
  const disposed: string[] = []
  const contextHandlers: ((request: ContextRequest) => void)[] = []
  const register = (name: string) => {
    registered.push(name)
    return { dispose: async () => void disposed.push(name) }
  }
  const dispose = await plugin.default.setup({
    shell: { hook: async () => register('shell') },
    session: {
      get: async () => ({ id: 'session-1' }),
      hook: async (name: string, handler: (request: ContextRequest) => void) => {
        if (name === 'prompt' && options.promptFails) {
          throw new Error('prompt hook is not supported')
        }
        if (name === 'context') {
          contextHandlers.push(handler)
        }
        return register(name)
      }
    },
    event: { async *subscribe() {} }
  })
  const request: ContextRequest = { system: [] }
  for (const handler of [...contextHandlers, ...contextHandlers]) {
    handler(request)
  }
  return { registered, disposed, dispose, system: request.system }
}

it.each([
  {
    name: 'a server whose terminals report their own status',
    options: { serve: true, tuiPlugin: true },
    hooks: ['shell', 'context']
  },
  {
    name: 'a server without the terminal plugin',
    options: { serve: true, tuiPlugin: false },
    hooks: ['shell', 'context', 'prompt']
  },
  {
    name: 'a single OpenCode process',
    options: { serve: false, tuiPlugin: true },
    hooks: ['shell', 'context', 'prompt']
  },
  {
    name: 'a build that cannot report status',
    options: { serve: false, tuiPlugin: true, promptFails: true },
    hooks: ['shell', 'context']
  }
])('gives the agent the browser instructions once in $name', async ({ options, hooks }) => {
  const plugin = await startPlugin(options)
  expect(plugin.registered).toEqual(hooks)
  expect(plugin.system).toEqual([{ type: 'text', text: WORKSPACE_BROWSER_GUIDANCE }])

  await plugin.dispose()
  expect(plugin.disposed.toSorted()).toEqual(hooks.toSorted())
})
