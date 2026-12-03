import type { GlobalSettings } from '../settings/global-settings-types'
import {
  getCommitMessageAgentSpec,
  type CommitMessageModelCapability
} from '../source-control/ai/generation/commit-message-agent-spec'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../source-control/ai/generation/commit-message-host-key'
import { getTextGenerationModels } from '../source-control/ai/settings/source-control-ai-model-selection'
import { normalizeSourceControlAiSettings } from '../source-control/ai/settings/source-control-ai-settings'
import { DRAFT_AGENTS, type DraftAgent } from './draft-generation'

export type TabNamingPreferences = { agent: DraftAgent; model: string; effort?: string }
type TabNamingSettings = Partial<
  Pick<
    GlobalSettings,
    'tabNaming' | 'defaultTuiAgent' | 'disabledTuiAgents' | 'sourceControlAi' | 'commitMessageAi'
  >
>

export type TabNamingModel = CommitMessageModelCapability & {
  agent: DraftAgent
  agentLabel: string
}

export function tabNamingModels(settings: TabNamingSettings): TabNamingModel[] {
  const source = normalizeSourceControlAiSettings(
    settings.sourceControlAi,
    settings.commitMessageAi
  )
  return DRAFT_AGENTS.flatMap((agent) => {
    const spec = getCommitMessageAgentSpec(agent)
    return !spec || settings.disabledTuiAgents?.includes(agent)
      ? []
      : getTextGenerationModels(
          spec.models,
          source,
          settings.commitMessageAi,
          LOCAL_COMMIT_MESSAGE_HOST_KEY,
          agent
        ).map((model) => ({ ...model, agent, agentLabel: spec.label }))
  })
}

export function resolveTabNamingPreferences(
  settings: TabNamingSettings
): TabNamingPreferences | null {
  const models = tabNamingModels(settings)
  const saved = settings.tabNaming
  const selected = models.find((model) => model.agent === saved?.agent && model.id === saved.model)
  const fallback = (agent: string | null | undefined) =>
    models.find((model) => model.agent === agent && model.isDefault) ??
    models.find(
      (model) =>
        model.agent === agent && model.id === getCommitMessageAgentSpec(model.agent)?.defaultModelId
    ) ??
    models.find((model) => model.agent === agent)
  const model =
    selected ??
    fallback(saved?.agent ?? settings.defaultTuiAgent) ??
    fallback('codex') ??
    fallback('claude')
  if (!model) {
    return null
  }
  const effort = selected?.thinkingLevels?.find((level) => level.id === saved?.effort)?.id
  return { agent: model.agent, model: model.id, ...(effort ? { effort } : {}) }
}
