import { useRef, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { BrowserTabTreePinTarget } from '@/lib/browser/tab-tree/browser-tab-tree-model'

export type WorkspaceTabActionOwner = BrowserTabTreePinTarget & { workspaceName: string }

export type WorkspaceTabAction = { label: string; select: () => void }

export function WorkspaceTabActionsButton({
  owner,
  actions,
  triggerRef
}: {
  owner: WorkspaceTabActionOwner | undefined
  actions: readonly WorkspaceTabAction[]
  triggerRef: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const actionSelected = useRef(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const label = t('browser.tabActions.title', 'Workspace tab actions')
  return (
    <DropdownMenu
      modal={false}
      open={menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open)
        if (open) {
          actionSelected.current = false
          setTooltipOpen(false)
        }
      }}
    >
      <Tooltip open={!menuOpen && tooltipOpen} onOpenChange={setTooltipOpen}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              type="button"
              disabled={!owner}
              variant="ghost-muted"
              size="icon-sm"
              aria-label={label}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        {!menuOpen ? (
          <TooltipContent side="top" sideOffset={4}>
            {label}
          </TooltipContent>
        ) : null}
      </Tooltip>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (actionSelected.current) {
            event.preventDefault()
          }
        }}
      >
        <DropdownMenuLabel variant="title" title={owner?.workspaceName}>
          <span className="block max-w-56 truncate">{owner?.workspaceName}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {actions.map(({ label: actionLabel, select }) => (
          <DropdownMenuItem
            key={actionLabel}
            onSelect={() => {
              actionSelected.current = true
              select()
            }}
          >
            {actionLabel}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
