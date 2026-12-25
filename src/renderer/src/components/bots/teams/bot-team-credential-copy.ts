// @protected-copy scope=file
import type { useTranslate } from '@/i18n/use-translate'
import {
  refusedTeamCredential,
  type TeamCredentialPlace
} from '../../../../../shared/bots/bot-team-credentials'

type Translate = ReturnType<typeof useTranslate>

function fieldLabel({ field, item }: TeamCredentialPlace, t: Translate): string {
  switch (field) {
    case 'team-name':
      return t('bots.teams.presetName', 'Team name')
    case 'name':
      return t('bots.teams.botName', 'Bot name')
    case 'purpose':
      return t('bots.teams.responsibility', 'Responsibility')
    case 'soul':
      return t('bots.teams.soul', 'SOUL guidance')
    case 'focus':
      return t('bots.teams.lookAroundFocus', 'What to look for')
    case 'intro':
      return t('bots.teams.intro', 'Introduction note')
    case 'connections':
      return t('bots.teams.connectionsMcp', 'Required MCP server name')
    case 'launch':
    case 'automation-launch':
      return t('bots.teams.model', 'Agent and model')
    case 'file':
      return item ?? t('bots.teams.assetsTitle', 'Skills and starter documents')
    case 'automation-title':
      return t('bots.teams.automationTitle', 'Automation name')
    case 'automation-prompt':
      return t('bots.teams.automationPrompt', 'Automation prompt')
    case 'automation-filter':
      return t('bots.teams.automationTextContains', 'Event text contains')
    case 'automation-webhook':
      return t('bots.teams.webhookConditions', 'Webhook payload conditions')
  }
}

/** "Planner: SOUL guidance", or "Planner: Automation prompt (Nightly check)". */
export function credentialPlaceLabel(place: TeamCredentialPlace, t: Translate): string {
  const label = fieldLabel(place, t)
  const field =
    place.item && place.field !== 'file'
      ? t('bots.teams.credentialAutomationField', '{{field}} ({{automation}})', {
          field: label,
          automation: place.item
        })
      : label
  return place.bot
    ? t('bots.teams.credentialPlace', '{{bot}}: {{field}}', { bot: place.bot, field })
    : field
}

/** A host's error as shown: a refused credential says where it is, in the owner's language. */
export function botTeamErrorText(message: string, t: Translate): string {
  const place = refusedTeamCredential(message)
  return place
    ? t('bots.teams.credentialRefused', 'Remove the credential from “{{place}}” and try again.', {
        place: credentialPlaceLabel(place, t)
      })
    : message
}
