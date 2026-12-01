import { normalizeSmartSkillPool } from '../../../shared/bots/bot-smart-skills'
import { smartDraftInstructionsPatch } from '../../../shared/text-generation/smart-draft-instructions'
import { normalizeDraftAgent } from '../../../shared/text-generation/draft-generation'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'

type SmartSettings = Pick<
  GlobalSettings,
  'smartDraftAgent' | 'smartDraftInstructions' | 'smartSkillPool'
>

export function smartSuggestionSettingsUpdates(
  current: SmartSettings,
  updates: SmartSettings
): SmartSettings {
  const sanitizedUpdates: SmartSettings = {}
  if ('smartDraftAgent' in updates) {
    sanitizedUpdates.smartDraftAgent = normalizeDraftAgent(updates.smartDraftAgent)
  }
  if ('smartDraftInstructions' in updates) {
    sanitizedUpdates.smartDraftInstructions = smartDraftInstructionsPatch(
      current.smartDraftInstructions,
      updates.smartDraftInstructions
    )
  }
  if ('smartSkillPool' in updates) {
    sanitizedUpdates.smartSkillPool = normalizeSmartSkillPool(updates.smartSkillPool)
  }
  return sanitizedUpdates
}
