import type { CommitMessagePlanInput, CommitMessagePlanResult } from './commit-message-plan-types'
import {
  generationArgumentText,
  generationOptionTokens,
  type GenerationArgument
} from './generation-argument'
import { textGenerationFailure } from '../../../text-generation/text-generation-failure-copy'
import { findOptionOccurrence } from '../../../cli/command-option-occurrence'
import { planAgentBinary } from '../../../agent-launch/startup/agent-command-plan'
import { withStartupUpdatePromptSuppressionEnv } from '../../../agent-launch/startup/agent-startup-update-prompt'

import {
  getCommitMessageAgentSpec,
  getCommitMessageModel,
  isCustomAgentId,
  type ClaudeGenerationArgOptions
} from './commit-message-agent-spec'
import { planCustomCommand } from './commit-message-prompt'
import {
  KIMI_VALUE_OPTIONS,
  findRecipeOption,
  planAdditionalAgentArgs,
  compactRecipeOptions
} from './commit-message-generation-options'
import {
  taskPolicyRecipeArgs,
  codexRecipeConfigArgs,
  applySingletonOptionOverrides
} from './commit-message-recipe-options'
import {
  isDirectOpenCodeGenerationCommand,
  openCodeGenerationLauncherBoundary,
  mergeOpenCodeGenerationArgs
} from '../../../text-generation/launch/opencode-generation-command'
import { buildAntigravityGenerationInput } from '../../../text-generation/output/antigravity-generation-stream'

const DEFAULT_SINGLETON_OPTIONS: readonly (readonly string[])[] = [['--model']]

function insertAdditionalAgentArgs(args: {
  baseArgs: GenerationArgument[]
  agentArgs: GenerationArgument[]
  promptDelivery: 'argv' | 'stdin' | 'file'
  prompt?: GenerationArgument
  /** Built-in argv, whose `--` before the prompt ends options; a custom `--` may pass args through a wrapper. */
  builtIn?: boolean
}): GenerationArgument[] {
  if (!args.agentArgs.length) {
    return args.baseArgs
  }
  const promptPlaceholderIndex = args.baseArgs.lastIndexOf('{prompt}')
  if (promptPlaceholderIndex !== -1) {
    const merged = [...args.baseArgs]
    merged.splice(promptPlaceholderIndex, 0, ...args.agentArgs)
    return merged
  }
  if (
    args.promptDelivery === 'argv' &&
    args.prompt !== undefined &&
    generationArgumentText(args.prompt).length > 0 &&
    args.baseArgs.at(-1) === args.prompt
  ) {
    const insertAt = args.builtIn && args.baseArgs.at(-2) === '--' ? -2 : -1
    return [
      ...args.baseArgs.slice(0, insertAt),
      ...args.agentArgs,
      ...args.baseArgs.slice(insertAt)
    ]
  }
  return [...args.baseArgs, ...args.agentArgs]
}

export function planCommitMessageGeneration(
  input: CommitMessagePlanInput,
  prompt: string,
  options: ClaudeGenerationArgOptions = {}
): CommitMessagePlanResult {
  if (isCustomAgentId(input.agentId)) {
    const command = input.customAgentCommand?.trim() ?? ''
    if (!command) {
      return { ok: false, ...textGenerationFailure('planCustomCommandEmpty') }
    }
    const planned = planCustomCommand(command, prompt, input.backslash)
    if (!planned.ok) {
      return { ok: false, error: planned.error }
    }
    const agentArgs = planAdditionalAgentArgs(input.agentArgs, input.backslash)
    if (!agentArgs.ok) {
      return agentArgs
    }
    const localArgs = insertAdditionalAgentArgs({
      baseArgs: planned.localArgs,
      agentArgs: agentArgs.args,
      promptDelivery: planned.stdinPayload === null ? 'argv' : 'stdin',
      prompt: planned.trailingPrompt
    })
    return {
      ok: true,
      localArgs,
      plan: {
        binary: planned.binary,
        args: localArgs.map(generationArgumentText),
        stdinPayload: planned.stdinPayload,
        label: planned.binary,
        ...(planned.env ? { env: planned.env } : {})
      }
    }
  }

  const spec = getCommitMessageAgentSpec(input.agentId)
  if (!spec) {
    return { ok: false, ...textGenerationFailure('planAgentUnsupported', { agent: input.agentId }) }
  }
  const model =
    options.discoveredModel?.id === input.model
      ? options.discoveredModel
      : getCommitMessageModel(input.agentId, input.model)
  if (!model) {
    return {
      ok: false,
      ...textGenerationFailure('planModelUnavailable', { model: input.model, label: spec.label })
    }
  }
  if (input.thinkingLevel) {
    if (!model.thinkingLevels && spec.modelSource !== 'dynamic') {
      return {
        ok: false,
        ...textGenerationFailure('planModelWithoutThinking', { model: model.label })
      }
    }
    if (model.thinkingLevels && !model.thinkingLevels.some((l) => l.id === input.thinkingLevel)) {
      return {
        ok: false,
        ...textGenerationFailure('planThinkingLevelInvalid', {
          level: input.thinkingLevel,
          model: model.label
        })
      }
    }
  }

  const argvPrompt =
    spec.promptDelivery === 'file'
      ? '@{prompt-file}'
      : spec.promptDelivery === 'argv'
        ? { value: prompt, literal: true as const }
        : ''
  const agentArgs = planAdditionalAgentArgs(input.agentArgs, input.backslash)
  if (!agentArgs.ok) {
    return agentArgs
  }
  const command = planAgentBinary(spec.binary, input.agentCommandOverride, input.backslash)
  if (!command.ok) {
    return { ok: false, error: command.error }
  }
  const prefixArgs = taskPolicyRecipeArgs(input.agentId, command.prefixArgs, {
    toolFree: input.toolFree,
    isPrefix: true,
    binary: command.binary
  })
  const recipeArgs = taskPolicyRecipeArgs(input.agentId, agentArgs.args, {
    toolFree: input.toolFree
  })
  const baseArgs = spec.buildArgs({
    prompt: argvPrompt,
    model: input.model,
    thinkingLevel: input.thinkingLevel,
    strictMcp: options.strictMcp,
    legacyToolPolicy: options.legacyToolPolicy,
    omitSessionPersistence: options.omitSessionPersistence,
    toolFree: input.toolFree,
    userArgs: [...prefixArgs, ...recipeArgs]
  })
  // Replace singleton values rather than stack them: yargs arrays crash CLIs such as OpenCode model.split.
  const merged = applySingletonOptionOverrides({
    generatedArgs: baseArgs,
    prefixArgs,
    recipeArgs,
    singletonOptions: spec.singletonOptions ?? DEFAULT_SINGLETON_OPTIONS,
    valueOptions: input.agentId === 'kimi' ? KIMI_VALUE_OPTIONS : []
  })
  const args =
    input.agentId === 'kimi'
      ? [...merged.generatedArgs, ...merged.recipeArgs]
      : insertAdditionalAgentArgs({
          baseArgs: merged.generatedArgs,
          agentArgs: merged.recipeArgs,
          promptDelivery: spec.promptDelivery,
          prompt: argvPrompt,
          builtIn: true
        })
  const generationArgs = mergeOpenCodeGenerationArgs(
    input.agentId,
    command.binary,
    merged.prefixArgs.map(generationArgumentText),
    args
  )
  const formatOption =
    input.agentId === 'opencode' || input.agentId === 'opencode2'
      ? findOptionOccurrence(generationOptionTokens(generationArgs), ['--format'], true)
      : null
  const kimiFormatOption =
    input.agentId === 'kimi'
      ? findRecipeOption(generationArgs, ['--output-format'], KIMI_VALUE_OPTIONS)
      : null
  const directOpenCode = isDirectOpenCodeGenerationCommand(
    command.binary,
    merged.prefixArgs.map(generationArgumentText)
  )
  const launcherBoundary = openCodeGenerationLauncherBoundary(
    command.binary,
    merged.nativePrefixArgs.map(generationArgumentText)
  )
  const nativePrefixArgs =
    launcherBoundary === null
      ? merged.nativePrefixArgs
      : merged.nativePrefixArgs.slice(0, launcherBoundary)
  const nativeRunOptions =
    launcherBoundary === null
      ? merged.nativePrefixOptions
      : [...merged.nativePrefixOptions, ...merged.nativePrefixArgs.slice(launcherBoundary)]
  const env = withStartupUpdatePromptSuppressionEnv(input.agentId, command.env)
  return {
    ok: true,
    localArgs: generationArgs,
    plan: {
      binary: command.binary,
      args: generationArgs.map(generationArgumentText),
      stdinPayload:
        input.agentId === 'antigravity'
          ? buildAntigravityGenerationInput(prompt)
          : spec.promptDelivery === 'stdin'
            ? prompt
            : null,
      ...(spec.promptDelivery === 'file'
        ? {
            promptFile: {
              content: prompt,
              argIndex: merged.prefixArgs.length + merged.generatedArgs.length - 1
            }
          }
        : {}),
      label: spec.label,
      ...(input.agentId === 'codex'
        ? {
            policyProbeArgs: [
              ...compactRecipeOptions(merged.prefixArgs.map(generationArgumentText), [
                '--model',
                '-m'
              ]),
              ...codexRecipeConfigArgs(merged.recipeArgs.map(generationArgumentText))
            ]
          }
        : {}),
      ...(input.agentId === 'antigravity'
        ? { policyProbeArgs: merged.prefixArgs.map(generationArgumentText) }
        : {}),
      ...(input.toolFree ? { toolFree: true } : {}),
      ...(input.agentId === 'opencode' || input.agentId === 'opencode2'
        ? {
            openCodeTask: {
              prefixArgs: directOpenCode ? [] : nativePrefixArgs.map(generationArgumentText),
              runArgs: directOpenCode
                ? generationArgs.slice(1).map(generationArgumentText)
                : [
                    ...nativeRunOptions.map(generationArgumentText),
                    ...args.slice(1).map(generationArgumentText)
                  ]
            }
          }
        : {}),
      ...(input.agentId === 'cursor' ? { outputFormat: 'cursor-text' as const } : {}),
      ...(formatOption?.value === 'json' ? { outputFormat: 'opencode-json' as const } : {}),
      ...(kimiFormatOption?.value === 'stream-json'
        ? { outputFormat: 'kimi-stream-json' as const }
        : {}),
      ...(input.agentId === 'antigravity'
        ? { outputFormat: 'antigravity-stream-json' as const }
        : {}),
      ...(env ? { env } : {})
    }
  }
}

export type {
  CommitMessagePlan,
  CommitMessagePlanInput,
  CommitMessagePlanResult
} from './commit-message-plan-types'
