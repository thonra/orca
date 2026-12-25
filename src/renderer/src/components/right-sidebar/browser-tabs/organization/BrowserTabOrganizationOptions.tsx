import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabTreeActionScope } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import type { BrowserTabOrganizationOperation } from '@/lib/browser/tab-tree/organization/browser-tab-organization-plan'
import { BrowserTabTreeActionScopeSelect } from '../BrowserTabTreeActionScopeSelect'

export function BrowserTabOrganizationOptions({
  scope,
  onScopeChange,
  showTreeScope,
  operations,
  onOperationsChange,
  loadUnloaded,
  onLoadUnloadedChange,
  busy
}: {
  scope: BrowserTabTreeActionScope
  onScopeChange: (scope: BrowserTabTreeActionScope) => void
  showTreeScope: boolean
  operations: ReadonlySet<BrowserTabOrganizationOperation>
  onOperationsChange: (operations: Set<BrowserTabOrganizationOperation>) => void
  loadUnloaded: boolean
  onLoadUnloadedChange: (loadUnloaded: boolean) => void
  busy: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const choices: { id: BrowserTabOrganizationOperation; label: string }[] = [
    { id: 'duplicates', label: t('browser.organize.duplicates', 'Deduplicate pages') },
    { id: 'obsolete', label: t('browser.organize.obsolete', 'Close obsolete pages') },
    { id: 'topics', label: t('browser.organize.topics', 'Group by topic') }
  ]
  return (
    <fieldset disabled={busy} className="space-y-3">
      {showTreeScope && (
        <BrowserTabTreeActionScopeSelect scope={scope} onScopeChange={onScopeChange} />
      )}
      <div className="space-y-2">
        {choices.map((choice) => (
          <div className="flex min-h-7 items-center gap-2" key={choice.id}>
            <Checkbox
              id={`${id}-${choice.id}`}
              checked={operations.has(choice.id)}
              disabled={busy}
              onCheckedChange={(checked) => {
                const next = new Set(operations)
                if (checked === true) {
                  next.add(choice.id)
                } else {
                  next.delete(choice.id)
                }
                onOperationsChange(next)
              }}
            />
            <Label htmlFor={`${id}-${choice.id}`}>{choice.label}</Label>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'browser.organize.rules',
          'You choose which duplicates to close. Pages where you entered something stay open. Grouping keeps tabs open.'
        )}
      </p>
      <div className="flex min-h-7 items-center gap-2">
        <Checkbox
          id={`${id}-load-unloaded`}
          checked={loadUnloaded}
          disabled={busy}
          onCheckedChange={(checked) => onLoadUnloadedChange(checked === true)}
        />
        <Label htmlFor={`${id}-load-unloaded`}>
          {t('browser.organize.loadUnloaded', 'Load unopened pages before preview')}
        </Label>
      </div>
    </fieldset>
  )
}
