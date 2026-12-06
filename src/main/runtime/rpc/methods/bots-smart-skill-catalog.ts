import { BotSmartSkillCatalogParams } from '../../../../shared/bots/bot-smart-skills'
import { smartSkillCatalog } from '../../../bots/bot-smart-skill-catalog'
import { defineMethod } from '../core'
import { ownerOnly } from './bots-caller-gates'

export const BOT_SMART_SKILL_CATALOG_METHOD = defineMethod({
  name: 'bots.smartSkillCatalog',
  permission: 'workspace',
  share: 'not-shared',
  params: BotSmartSkillCatalogParams,
  handler: (params, context) => {
    ownerOnly(context, 'Only the owner can choose skills for a new Bot.')
    return smartSkillCatalog(context.runtime, params.refresh)
  }
})
