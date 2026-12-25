import { guardClaudeSdkStdin } from './sdk-transport/claude-agent-sdk-stdin-guard'
import { withOrcaClaudeChatEntrypoint } from '../../shared/agent-launch/startup/claude-chat-entrypoint'
import { loadClaudeAgentSdk } from './claude-agent-sdk-loader'
import { claudeStartupAnswerObservation } from './child-process/claude-startup-answer-observation'
import type { ProviderProcessSpawner } from '../provider-process/provider-process-spawn'
import type * as ClaudeAgentSdk from '@anthropic-ai/claude-agent-sdk'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { spawnProcess } from '@orca/process-host'
import { buildClaudeChildProcessEnv } from './child-process/claude-child-process-environment'
import { withoutInheritedClaudeConfigDir } from './structured/launch/claude-config-dir-pin'
import { withoutRejectedClaudeApiKey } from './configuration/claude-rejected-api-key'
import {
  createClaudeControlSurface,
  type ClaudeControlSurface
} from './sdk-transport/claude-agent-sdk-control-requests'
import { withTimeout } from '../../shared/concurrency/promise-timeout-fallback'
import { claudeChildCloseProven } from './child-process/claude-child-exit-proof-ladder'
import { createClaudeCodeProcessSpawn } from './child-process/claude-agent-sdk-process-spawn'
import {
  claudeUnwrittenUserMessageError,
  createClaudeUserMessageQueue
} from './sdk-transport/claude-agent-sdk-user-message-queue'
import type { ClaudeStructuredSdkOptions } from './structured/launch/claude-structured-launch-resolution'
import { withProviderSpawnAbsence } from '../provider-process/provider-executable-missing'
import { claudeStreamJsonExitError } from './sdk-transport/claude-stream-json-exit-error'
import { withObservedProviderExit } from '../native-chat/agent-session-wire/startup/structured-agent-session-failure-text'
import type { ProviderProcessCloseOptions } from '../provider-process/provider-process-close'
import { withLostProviderOutcome } from '../provider-process/provider-process-exit-status'
import type {
  ClaudeChildExitVerdict,
  ClaudeStreamJsonConnectionHandlers
} from './claude-stream-json-connection-handlers'

export type { ClaudeChildExitVerdict } from './claude-stream-json-connection-handlers'
export type { ClaudeStreamJsonConnectionHandlers } from './claude-stream-json-connection-handlers'

/** Bound output draining after proven exit so inherited pipes cannot hold close open. */
export const CLAUDE_READER_DRAIN_AFTER_EXIT_MS = 2_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

export type ClaudeStreamJsonLaunch = {
  /** Orca's resolved user CLI; the SDK falls back to a bundled binary that is not installed. */
  pathToClaudeCodeExecutable: string
  prefixArgs?: readonly string[]
  options: ClaudeStructuredSdkOptions
  cwd: string
  env?: Record<string, string>
  /** Delete these keys after merging inherited and launch env. */
  envToDelete?: readonly string[]
  /** Runs with the child's final cwd and env just before it spawns. */
  beforeSpawn?: (cwd: string, env: Record<string, string>) => Promise<void>
  /** The chat whose agent runs under the terminal daemon where it can, so it outlives a restart. */
  relayChatKey?: string
}

export type ClaudeStreamJsonConnection = ClaudeControlSurface & {
  readonly pid: number | undefined
  /** Settles once the CLI starts or its launch fails. */
  readonly spawned?: Promise<void>
  readonly closed: boolean
  /** Its transport failed while no close was asked for and its agent was not seen to exit. */
  readonly faulted?: boolean
  /** What the ladder has observed so far; read after a `close()` that returned false. */
  readonly exitVerdict: ClaudeChildExitVerdict
  readonly executableMissing?: boolean
  /** Handed to the terminal host at quit, where the agent keeps running. */
  readonly handedOff?: boolean
  exited?: Promise<Error>
  startupFailure?: () => Error | undefined
  pauseReading?: () => void
  resumeReading?: () => void
  send: (
    message: Record<string, unknown>,
    beforeDispatch?: () => Promise<void>,
    beforeWrite?: () => void
  ) => Promise<void>
  /** Resolves true after processless settlement, or root exit plus observed tree exit. */
  close: (options?: ProviderProcessCloseOptions) => Promise<boolean>
}

export async function openClaudeStreamJsonConnection(
  launch: ClaudeStreamJsonLaunch,
  handlers: ClaudeStreamJsonConnectionHandlers = {},
  spawnImpl: ProviderProcessSpawner = spawnProcess,
  queryImpl?: typeof ClaudeAgentSdk.query
): Promise<ClaudeStreamJsonConnection> {
  const { query } = await loadClaudeAgentSdk()
  const startup = claudeStartupAnswerObservation(handlers.onStdout)
  const spawner = createClaudeCodeProcessSpawn(spawnImpl, process.platform, launch, startup.feed)
  // Always supply scrubbed env to prevent ambient auth leaks; only launch.env may pin CLAUDE_CONFIG_DIR.
  const inheritedEnv = withoutInheritedClaudeConfigDir(process.env)
  const env = await withoutRejectedClaudeApiKey(
    buildClaudeChildProcessEnv(launch.env, { inheritedEnv, envToDelete: launch.envToDelete })
  )
  await launch.beforeSpawn?.(launch.cwd, env)
  const inbox = createClaudeUserMessageQueue()
  const session = (queryImpl ?? query)({
    prompt: inbox.messages,
    options: {
      ...launch.options,
      cwd: launch.cwd,
      env: withOrcaClaudeChatEntrypoint(env, process.platform),
      pathToClaudeCodeExecutable: launch.pathToClaudeCodeExecutable,
      spawnClaudeCodeProcess: spawner.spawn,
      ...spawner.agentEndedCanUseTool(handlers.canUseTool),
      ...spawner.agentEndedOnElicitation(handlers.onElicitation),
      ...(handlers.onUserDialog ? { onUserDialog: handlers.onUserDialog } : {})
    }
  })
  // A failed launch also fails the stand-in the SDK holds, which ends the query.
  await spawner.bound
  const managed = spawner.managed
  const child = managed?.child
  if (!child || !managed) {
    throw new Error('the claude agent SDK returned without spawning a child')
  }
  guardClaudeSdkStdin(child.stdin, inbox.prepareSdkWrite)
  const exited = Promise.withResolvers<Error>()
  let closing = false
  let terminalError: Error | null = null
  let faultReported = false
  let exitReported = false
  let closePromise: Promise<boolean> | null = null
  let readingBarrier: PromiseWithResolvers<void> | null = null
  const pauseReading = (): void => {
    if (closing || managed.rootVerdict === 'exited' || terminalError || readingBarrier) {
      return
    }
    readingBarrier = Promise.withResolvers<void>()
  }
  const resumeReading = (): void => {
    readingBarrier?.resolve()
    readingBarrier = null
  }
  const waitUntilReadable = (): Promise<void> => readingBarrier?.promise ?? Promise.resolve()
  // Share descendant evidence across close retries and fault cleanup.
  const tree = spawner.treeReaper(() => managed.rootVerdict === 'exited')

  // Observe descendants on first output to avoid startup scans while still catching natural-exit races.
  let outputObservationArmed = false
  const armTreeOnOutput = (): void => {
    if (outputObservationArmed) {
      return
    }
    outputObservationArmed = true
    void (tree.refresh?.() ?? tree.capture())
  }
  child.stderr.on('data', armTreeOnOutput)
  // The SDK may consume early stderr synchronously; its bounded tail preserves that observation.
  if (managed.stderrTail().length > 0) {
    armTreeOnOutput()
  }

  const handleUnexpectedEnd = (cause?: Error, settled = false): void => {
    resumeReading()
    if (!terminalError) {
      const error = claudeStreamJsonExitError(managed.stderrTail(), managed.exitStatus, cause)
      terminalError = withProviderSpawnAbsence(error, managed.spawnAbsence)
    }
    withLostProviderOutcome(terminalError, child)
    // Drained EOF can reach the SDK before the same child's exit/close publishes its proof.
    if (child.outcomeLost && !managed.exitStatus && !settled) {
      return
    }
    // One physical exit reaches both callbacks; mark it first so onFault cannot treat it as live-root.
    if (managed.rootExitObserved && !closing) {
      withObservedProviderExit(terminalError)
    }
    inbox.fail(terminalError)
    if (!closing && !faultReported) {
      faultReported = true
      handlers.onFault?.(terminalError)
    }
    if (managed.rootVerdict === 'exited' && !managed.processless && !exitReported) {
      exitReported = true
      handlers.onExit?.(terminalError, { expected: closing })
      exited.resolve(terminalError)
    }
  }

  const handleTransportFailure = async (error: Error): Promise<void> => {
    if (!closing && managed.rootVerdict !== 'exited') {
      await tree.reap()
    }
    // A broken pipe can precede the same child's spawn failure or drained exit diagnostic.
    await withTimeout(managed.exitPromise, CLAUDE_READER_DRAIN_AFTER_EXIT_MS, undefined)
    handleUnexpectedEnd(error)
  }

  const readerDone = (async () => {
    try {
      const iterator = session[Symbol.asyncIterator]()
      let completed = false
      try {
        for (;;) {
          await waitUntilReadable()
          const next = await iterator.next()
          if (next.done) {
            completed = true
            break
          }
          await waitUntilReadable()
          if (!isRecord(next.value)) {
            throw new Error('claude stream-json yielded a non-object message')
          }
          handlers.onMessage?.(next.value)
          spawner.handled(next.value)
        }
      } finally {
        if (!completed) {
          await iterator.return?.()
        }
      }
    } catch (error: unknown) {
      await handleTransportFailure(error instanceof Error ? error : new Error(String(error)))
    }
  })()

  managed.onExit(() => handleUnexpectedEnd())
  child.on('error', (error) => {
    if (!closing && managed.rootVerdict !== 'exited') {
      void tree.reap()
    }
    handleUnexpectedEnd(error)
  })
  child.on('close', () => handleUnexpectedEnd(undefined, true))
  child.stdin.on('error', (error) => {
    if (!closing) {
      void handleTransportFailure(error)
    }
  })

  const send: ClaudeStreamJsonConnection['send'] = (message, beforeDispatch, beforeWrite) => {
    if (
      closing ||
      managed.rootVerdict === 'exited' ||
      terminalError ||
      child.stdin.destroyed ||
      !child.stdin.writable
    ) {
      return Promise.reject(
        claudeUnwrittenUserMessageError(
          terminalError ?? new Error('claude stream-json connection is closed')
        )
      )
    }
    startup.finish()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: dispatch constructs the SDK user envelope after mapping every content block.
    return inbox.push(message as unknown as SDKUserMessage, beforeDispatch, beforeWrite)
  }

  const isHandedOff = (): boolean => 'handedOff' in child && child.handedOff === true

  const close = (options?: ProviderProcessCloseOptions): Promise<boolean> => {
    closePromise ??= (async () => {
      closing = true
      resumeReading()
      const refresh = child.waitForClaudeRefresh?.()
      if (refresh) {
        await refresh
      }
      // Capture before stopping: exited roots can leave reparented descendants undiscoverable.
      await (tree.refresh?.() ?? tree.capture())
      inbox.end()
      const result = await managed.closeWriter(tree, options)
      inbox.fail(new Error('claude stream-json connection closed'))
      if (!claudeChildCloseProven(result) && result.killDelivered !== true) {
        if (managed.lastCloseResult?.root === 'exited' && managed.lastCloseResult.tree === 'live') {
          console.warn('[claude-stream-json] root exited but a descendant survived the close:', {
            pid: spawner.pid
          })
        }
        closePromise = null
        return false
      }
      if (
        !isHandedOff() &&
        (await withTimeout<void | false>(readerDone, CLAUDE_READER_DRAIN_AFTER_EXIT_MS, false)) ===
          false
      ) {
        console.warn('[claude-stream-json] output still open after the proven exit:', {
          pid: spawner.pid
        })
      }
      startup.finish()
      return true
    })()
    return closePromise
  }

  return {
    ...createClaudeControlSurface(session),
    startupFailure: startup.failure,
    exited: exited.promise,
    spawned: spawner.spawned,
    get pid() {
      return spawner.pid
    },
    get closed() {
      return closing || managed.rootVerdict === 'exited' || terminalError !== null
    },
    get faulted() {
      return terminalError !== null && !closing && managed.rootVerdict !== 'exited'
    },
    get executableMissing() {
      return managed.executableMissing
    },
    get handedOff() {
      return isHandedOff()
    },
    get exitVerdict() {
      const killDelivered = Boolean(tree.killDelivered || managed.lastCloseResult?.killDelivered)
      const outcomeLost = Boolean(managed.exitStatus?.outcomeLost || child.outcomeLost)
      return {
        root: managed.rootVerdict,
        tree: tree.treeVerdict,
        ...(killDelivered ? { killDelivered: true as const } : {}),
        ...(outcomeLost ? { outcomeLost: true as const } : {}),
        ...(managed.processless ? { processless: true } : {})
      } as const
    },
    pauseReading,
    resumeReading,
    send,
    close
  }
}
