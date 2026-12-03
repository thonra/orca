import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import type { CommitMessageModel } from '../../../shared/source-control/ai/generation/commit-message-agent-spec'
import type { SmartDraftOperation } from '../../../shared/text-generation/smart-draft-instructions'
import type { DraftAgent } from '../../../shared/text-generation/draft-generation'
import { runGenerationRequest } from '../agent-generation-request'
import { spawnSourceControlAgent } from '../execution/source-control-agent-launch'
import { cancelLocalGeneration } from '../execution/source-control-generation-lanes'
import {
  prepareCodexOrClaudeTextGenerationEnv,
  type CommitMessageAgentEnvironmentResolvers
} from '../execution/commit-message-agent-environment'

export async function runReplyOnlyGeneration(input: {
  operation: SmartDraftOperation | 'tab-naming'
  agent: DraftAgent
  model: string
  effort?: string
  laneId?: string
  requireRequestedModel: boolean
  usesOrcaDefaultModel?: boolean
  agentCommandOverride?: string
  resolvers: CommitMessageAgentEnvironmentResolvers | undefined
  preparedEnvironment?: Extract<
    Awaited<ReturnType<typeof prepareCodexOrClaudeTextGenerationEnv>>,
    { ok: true }
  >
  discoveredModel?: CommitMessageModel
  shouldExecute?: () => boolean
  signal: AbortSignal
  prompt: string
}) {
  const { operation, agent, model, effort, prompt, signal } = input
  const prepared =
    input.preparedEnvironment ??
    (await waitForPromiseWithSignal(
      prepareCodexOrClaudeTextGenerationEnv(agent, input.resolvers),
      signal
    ))
  if (!prepared.ok) {
    return null
  }
  signal.throwIfAborted()
  const cwd = await mkdtemp(join(tmpdir(), 'orca-text-task-'))
  const cancel = () => cancelLocalGeneration(operation, cwd, input.laneId)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    signal.throwIfAborted()
    return await runGenerationRequest({
      operation,
      target: { kind: 'local', cwd, env: prepared.env, laneId: input.laneId },
      params: {
        agentId: agent,
        model,
        thinkingLevel: effort,
        usesOrcaDefaultModel: input.usesOrcaDefaultModel,
        agentCommandOverride: input.agentCommandOverride
      },
      prompt,
      spawnAgent: spawnSourceControlAgent,
      requireRequestedModel: input.requireRequestedModel,
      discoveredModel: input.discoveredModel,
      shouldExecute: () => !signal.aborted && (input.shouldExecute?.() ?? true)
    })
  } finally {
    signal.removeEventListener('abort', cancel)
    await rm(cwd, { recursive: true, force: true }).catch(() => undefined)
  }
}
