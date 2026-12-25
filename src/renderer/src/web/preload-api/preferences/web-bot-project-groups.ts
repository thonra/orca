import type { PreloadApi } from '../../../../../preload/api-types'
import {
  normalizeBotProjectGroups,
  updateBotProjectGroupAssignment
} from '../../../../../shared/bots/bot-project-groups'
import type { PersistedUIState } from '../../../../../shared/orca-profiles/persisted-ui-state-types'
import { UI_STORAGE_KEY, readJson, writeJson } from '../web-storage'

export const setWebBotProjectGroup: PreloadApi['ui']['setBotProjectGroup'] = async (bot, group) => {
  const current = readJson<Partial<PersistedUIState>>(UI_STORAGE_KEY, {})
  const preferences = updateBotProjectGroupAssignment(
    normalizeBotProjectGroups(current.botProjectGroups),
    bot,
    group
  )
  writeJson(UI_STORAGE_KEY, { ...current, botProjectGroups: preferences })
  return preferences
}
