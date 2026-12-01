import { useContext, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { useTranslate } from '@/i18n/use-translate'
import { ProjectGroupDraftSlots } from '../../chrome/project-group-draft-slots'

export function ProjectGroupNameDialogSurface({
  title,
  description,
  busy,
  scrollable,
  contentRef,
  onOpenAutoFocus,
  onCloseAutoFocus,
  children
}: {
  title: string
  description: string | undefined
  busy: boolean
  scrollable: boolean
  contentRef: (node: HTMLDivElement | null) => void
  onOpenAutoFocus: (event: Event) => void
  onCloseAutoFocus: (event: Event) => void
  children: ReactNode
}) {
  const { pane, dismiss } = useContext(ProjectGroupDraftSlots)
  const t = useTranslate()
  return (
    <DialogContent
      ref={contentRef}
      scrollable={scrollable}
      busy={busy}
      animate={false}
      showCloseButton={pane ? false : undefined}
      className={cn('max-w-sm sm:max-w-sm', pane && 'min-[68rem]:max-w-3xl')}
      onEscapeKeyDown={(event) => {
        if (dismiss) {
          event.preventDefault()
          dismiss()
        }
      }}
      onKeyDown={(event) => {
        // Keep focus in this form when a nonmodal layer consumes Escape.
        if (
          dismiss &&
          event.key === 'Escape' &&
          !isImeOwnedKeyboardEvent(event) &&
          event.target instanceof Element &&
          event.target.closest('[role="dialog"]') === event.currentTarget
        ) {
          event.preventDefault()
          event.stopPropagation()
          dismiss()
        }
      }}
      {...(description ? {} : { 'aria-describedby': undefined })}
      onOpenAutoFocus={onOpenAutoFocus}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className={cn(pane && 'grid gap-4 min-[68rem]:grid-cols-[minmax(0,1fr)_20rem]')}>
        <div className="min-w-0 space-y-4">
          <DialogHeader
            className={cn(pane && 'min-h-7 flex-row items-center justify-between text-left')}
          >
            <DialogTitle className="text-sm">{title}</DialogTitle>
            {pane ? (
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={busy}
                  aria-label={t('auto.components.ui.dialog.f26c4baeda', 'Close')}
                >
                  <X aria-hidden />
                </Button>
              </DialogClose>
            ) : null}
            {description ? (
              <DialogDescription className="text-xs">{description}</DialogDescription>
            ) : null}
          </DialogHeader>
          {children}
        </div>
        {pane}
      </div>
    </DialogContent>
  )
}
