import type { GenerationArgument } from './generation-argument'
import type { TextGenerationFailureFields } from '../../../text-generation/text-generation-failure-copy'
import type { CommandTemplateBackslash } from './commit-message-prompt'
import type { TuiAgent } from '../../../agent-launch/catalog/tui-agent'

// Share pure request/prompt-to-spawn validation and argv planning between local main and SSH JSON-RPC generators.

export type CommitMessagePlanInput = {
  agentId: TuiAgent | 'custom'
  /** Default POSIX escapes; use literal backslashes only for known native-Windows execution, where they separate paths (#11375). */
  backslash?: CommandTemplateBackslash
  model: string
  thinkingLevel?: string
  customAgentCommand?: string
  agentCommandOverride?: string
  agentArgs?: string
  /** The prompt is the user's own words, not a repo task: the agent gets no tools where its CLI allows. */
  toolFree?: boolean
}

export type CommitMessagePlan<Argument = string> = {
  binary: string
  args: Argument[]
  /** Non-null when the prompt should be piped via stdin. */
  stdinPayload: string | null
  /** Execution-host-owned prompt attachment, materialized only when starting the process. */
  promptFile?: { content: string; argIndex: number }
  /** Task-owned UTF-8 policy artifacts, materialized on the execution host. */
  taskFiles?: { name: string; content: string; argIndex?: number; interpolateDirectory?: boolean }[]
  policyProbeArgs?: string[]
  /** True when the run carries zero workspace/tool authority (e.g. dictation cleanup). */
  toolFree?: boolean
  /** Human-readable label used in error prefixes (e.g. "Claude failed: ..."). */
  label: string
  /** Leading command assignments, applied on the execution host. */
  env?: Record<string, string>
  outputFormat?: 'cursor-text' | 'opencode-json' | 'antigravity-stream-json' | 'kimi-stream-json'
  /** Resolved native-task inputs; the receiving execution runtime owns the server. */
  openCodeTask?: { prefixArgs: string[]; runArgs: string[] }
}

export type CommitMessagePlanResult =
  | { ok: true; plan: CommitMessagePlan; localArgs: GenerationArgument[] }
  | ({ ok: false } & TextGenerationFailureFields)
