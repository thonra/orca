import { useAppStore } from '@/store'
import { readNativeDetectedAgents } from '@/store/slices/agent-inventory/local-detected-agent-store-state'
import {
  DRAFT_AGENTS,
  normalizeDraftAgent
} from '../../../../shared/text-generation/draft-generation'

export function useSmartDraftAgent() {
  const detected = useAppStore(readNativeDetectedAgents)
  const ensureAgents = useAppStore((state) => state.ensureNativeDetectedAgents)
  const saved = useAppStore((state) => state.settings?.smartDraftAgent)
  const defaultAgent = useAppStore((state) => state.settings?.defaultTuiAgent)
  const disabled = useAppStore((state) => state.settings?.disabledTuiAgents)
  const agents = DRAFT_AGENTS.filter(
    (agent) => detected?.includes(agent) && !disabled?.includes(agent)
  )
  const preferred = normalizeDraftAgent(saved) ?? normalizeDraftAgent(defaultAgent)
  return {
    agents,
    agent: agents.find((choice) => choice === preferred) ?? agents[0],
    detected,
    ensureAgents
  }
}
