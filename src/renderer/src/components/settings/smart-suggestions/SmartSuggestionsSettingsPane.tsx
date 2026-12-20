import { useAppStoreKey } from '@/store/use-app-store-keys'
import { SmartSkillPoolSettings } from './SmartSkillPoolSettings'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  SMART_DRAFT_INSTRUCTION_LIMIT,
  SMART_DRAFT_OPERATIONS,
  type SmartDraftOperation
} from '../../../../../shared/text-generation/smart-draft-instructions'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { smartSuggestionsSettingsCopy } from './smart-suggestions-settings-copy'

function DraftInstructionsRow({
  operation,
  label
}: {
  operation: SmartDraftOperation
  label: string
}) {
  const t = useTranslate()
  const id = useId()
  const saved = useAppStoreKey(
    'settings',
    (value) => value?.smartDraftInstructions?.[operation] ?? ''
  )
  const settingsReady = useAppStoreKey('settings', (value) => value !== null)
  const [edit, setEdit] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const text = edit ?? saved
  const dirty = text.trim() !== saved
  const save = (next: string) => {
    setSaving(true)
    setFailed(false)
    void useAppStore
      .getState()
      .updateSettingsOrThrow({ smartDraftInstructions: { [operation]: next.trim() } })
      .then(
        () => setEdit(null),
        () => setFailed(true)
      )
      .finally(() => setSaving(false))
  }

  return (
    <div data-settings-row="" className="space-y-2 py-3" role="group" aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <Label id={id} htmlFor={`${id}-input`} variant="settings">
          {label}
        </Label>
        <span className="text-xs text-muted-foreground">
          {saved
            ? t('settings.smartSuggestions.custom', 'Custom')
            : t('settings.smartSuggestions.builtIn', 'Orca defaults')}
        </span>
      </div>
      <Textarea
        id={`${id}-input`}
        rows={3}
        value={text}
        maxLength={SMART_DRAFT_INSTRUCTION_LIMIT}
        placeholder={t('settings.smartSuggestions.optional', 'Optional drafting instructions')}
        disabled={!settingsReady || saving}
        onChange={(event) => {
          setEdit(event.target.value)
          setFailed(false)
        }}
      />
      {failed && (
        <p role="alert" className="text-xs text-destructive">
          {t('settings.smartSuggestions.saveFailed', 'Couldn’t save these instructions.')}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving || (!saved && !text)}
          onClick={() => save('')}
        >
          {t('settings.smartSuggestions.reset', 'Reset')}
        </Button>
        <Button type="button" size="sm" disabled={saving || !dirty} onClick={() => save(text)}>
          {t('settings.smartSuggestions.save', 'Save')}
        </Button>
      </div>
    </div>
  )
}

export function SmartSuggestionsSettingsPane() {
  const t = useTranslate()
  const { operations } = smartSuggestionsSettingsCopy(t)
  return (
    <div className="space-y-8">
      <SettingsGroup title={t('settings.smartSuggestions.instructions', 'Drafting instructions')}>
        {SMART_DRAFT_OPERATIONS.map((operation) => (
          <DraftInstructionsRow
            key={operation}
            operation={operation}
            label={operations[operation]}
          />
        ))}
      </SettingsGroup>
      <SmartSkillPoolSettings />
    </div>
  )
}
