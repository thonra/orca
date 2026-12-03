import { useId } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabTreeActionScope } from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'

export function BrowserTabTreeActionScopeSelect({
  scope,
  onScopeChange
}: {
  scope: BrowserTabTreeActionScope
  onScopeChange: (scope: BrowserTabTreeActionScope) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t('browser.tabActions.webScope', 'Web scope')}</Label>
      <Select
        value={scope}
        onValueChange={(value) => onScopeChange(value === 'tree' ? 'tree' : 'workspace')}
      >
        <SelectTrigger id={id} size="sm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="workspace">
            {t('browser.tabActions.currentWorkspace', 'Current workspace')}
          </SelectItem>
          <SelectItem value="tree">
            {t('browser.tabActions.displayedTree', 'Displayed browser tree')}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
