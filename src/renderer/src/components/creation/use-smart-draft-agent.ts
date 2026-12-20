import { appStoreActions } from '@/store/actions'
import { useAppStoreKey, useAppStoreFields } from '@/store/use-app-store-keys'
import { readNativeDetectedAgents } from '@/store/slices/agent-inventory/local-detected-agent-store-state'
import {
  DRAFT_AGENTS,
  normalizeDraftAgent
} from '../../../../shared/text-generation/draft-generation'

export function useSmartDraftAgent() {
  const detected = useAppStoreFields(['localDetectedAgentIdsByContext'], readNativeDetectedAgents)
  const ensureAgents = appStoreActions.ensureNativeDetectedAgents
  const saved = useAppStoreKey('settings', (value) => value?.smartDraftAgent)
  const defaultAgent = useAppStoreKey('settings', (value) => value?.defaultTuiAgent)
  const disabled = useAppStoreKey('settings', (value) => value?.disabledTuiAgents)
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
