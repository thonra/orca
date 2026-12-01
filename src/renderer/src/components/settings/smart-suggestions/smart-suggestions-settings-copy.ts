import type { Translate } from '@/i18n/use-translate'
import type { SmartDraftOperation } from '../../../../../shared/text-generation/smart-draft-instructions'

export function smartSuggestionsSettingsCopy(t: Translate) {
  return {
    title: t('settings.smartSuggestions.title', 'Smart Suggestions'),
    description: t(
      'settings.smartSuggestions.description',
      'Customize how Smart drafts in this Orca profile.'
    ),
    operations: {
      'project-group-draft': t('settings.smartSuggestions.group', 'Project Group'),
      'folder-workspace-draft': t('settings.smartSuggestions.folder', 'Folder Workspace'),
      'bot-draft': t('settings.smartSuggestions.bot', 'Bot')
    } satisfies Record<SmartDraftOperation, string>
  }
}
