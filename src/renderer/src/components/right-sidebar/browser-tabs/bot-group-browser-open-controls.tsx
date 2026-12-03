import { useId, useState } from 'react'
import { Link2, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { openWorkspaceBrowserTab } from '@/lib/browser/workspace/workspace-browser-tab-open'
import type { BotGroupBrowserOwner } from '@/lib/browser/workspace/bot-group-browser-owner'
import { showBrowserOpenFailure } from '@/lib/browser/workspace/workspace-browser-open-failure-toast'
import { validateTarget } from '@/lib/browser/workspace/workspace-browser-tab-presentation'

type GroupBrowserOpenTarget = { worktreeId: string; owner: BotGroupBrowserOwner }

export function BotGroupBrowserOpenPage({
  worktreeId,
  owner
}: GroupBrowserOpenTarget): React.JSX.Element {
  const t = useTranslate()
  const [pending, setPending] = useState(false)

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={pending}
      onClick={() => {
        const state = useAppStore.getState()
        setPending(true)
        void openWorkspaceBrowserTab({
          workspaceId: worktreeId,
          botGroupOwner: owner,
          url: state.browserDefaultUrl ?? 'about:blank',
          intent: { kind: 'new-tab' },
          selectWorktree: false
        })
          .catch(showBrowserOpenFailure)
          .finally(() => setPending(false))
      }}
    >
      <Plus aria-hidden />
      {t('bots.groups.browserOpenPage', 'Open page')}
    </Button>
  )
}

export function BotGroupBrowserAddUrl({
  worktreeId,
  owner
}: GroupBrowserOpenTarget): React.JSX.Element {
  const t = useTranslate()
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [pending, setPending] = useState(false)
  const label = t('bots.groups.browserAddUrl', 'Add URL')

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost-muted" size="toolbar">
          <Link2 aria-hidden />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="end"
        sideOffset={6}
        className="w-72 max-w-(--radix-popover-content-available-width)"
      >
        <form
          className="space-y-3 p-3"
          onSubmit={(event) => {
            event.preventDefault()
            const target = url.trim()
            if (!validateTarget(target)) {
              setInvalid(true)
              return
            }
            setPending(true)
            void openWorkspaceBrowserTab({
              workspaceId: worktreeId,
              botGroupOwner: owner,
              url: target,
              intent: { kind: 'url' },
              focusOnCreate: false,
              selectWorktree: false
            })
              .then(() => {
                setUrl('')
                setOpen(false)
              }, showBrowserOpenFailure)
              .finally(() => setPending(false))
          }}
        >
          <div className="space-y-2">
            <Label variant="settings" htmlFor={fieldId}>
              {t('bots.groups.browserUrlField', 'Page URL')}
            </Label>
            <Input
              id={fieldId}
              density="compact"
              inputMode="url"
              surface="background"
              focusFeedback="border"
              aria-invalid={invalid}
              aria-describedby={invalid ? `${fieldId}-error` : undefined}
              value={url}
              onChange={(event) => {
                setUrl(event.target.value)
                setInvalid(false)
              }}
            />
            {invalid && (
              <p id={`${fieldId}-error`} role="alert" className="text-xs text-destructive">
                {t('bots.groups.browserInvalidUrl', 'Enter an HTTP or HTTPS URL.')}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => setOpen(false)}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="xs" disabled={!url.trim() || pending}>
              {label}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
