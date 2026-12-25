// @protected-copy scope=file
import type { ReactNode, RefObject } from 'react'
import { DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { DEFAULT_BOT_AVATAR_COLOR } from '../../../../shared/bots/bot-avatar-color'
import { pictureTintFor } from './avatars/avatar-picture-tint'
import { keyboardNavMarkerHandlers } from './create/new-bot-bare-fields'
import type { NewBotPicture } from './avatars/use-new-bot-picture'

export function NewBotDialogContent({
  picture,
  link,
  wide,
  smartOpen,
  shownOrigin,
  focusForm,
  formRef,
  nameRef,
  justCreated,
  returnFocusTo,
  children
}: {
  picture: NewBotPicture
  link: boolean
  wide: boolean
  smartOpen: boolean
  shownOrigin: string | undefined
  focusForm: boolean
  formRef: RefObject<HTMLFormElement | null>
  nameRef: RefObject<HTMLInputElement | null>
  justCreated: () => boolean
  returnFocusTo?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const t = useTranslate()
  // A mascot's band is its tile color; a picture's is its background's, read when it was taken in.
  const band = picture.shownUpload
    ? pictureTintFor(picture.shownUpload)
    : (picture.color ?? DEFAULT_BOT_AVATAR_COLOR)
  const bandStyle: React.CSSProperties & { '--new-bot-band': string } = {
    '--new-bot-band': band ?? DEFAULT_BOT_AVATAR_COLOR
  }

  return (
    <DialogContent
      size="form"
      // Running someone else's instructions: a plugin theme never restyles it.
      surface={link ? 'security' : undefined}
      showCloseButton
      className={cn(
        'max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] grid-rows-[auto_minmax(0,1fr)] overflow-hidden',
        wide && 'max-w-xl sm:max-w-xl',
        smartOpen && 'sm:max-w-4xl'
      )}
      // Only a proposal's origin describes it; without one there is no description to point at.
      {...(shownOrigin ? {} : { 'aria-describedby': undefined })}
      {...keyboardNavMarkerHandlers}
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        // A template's or a link's name is already set: focus stays off it, so a long one shows its
        // start with "…"; ⌘↩ still creates. Otherwise the name, not Radix's first tabbable, so typing
        // names the bot.
        if (focusForm) {
          formRef.current?.focus()
        } else {
          nameRef.current?.focus()
        }
      }}
      onCloseAutoFocus={(event) => {
        // The new bot's page is opening and its composer takes focus; the New bot button must not.
        if (justCreated()) {
          event.preventDefault()
        } else if (returnFocusTo?.current) {
          event.preventDefault()
          returnFocusTo.current.focus()
        }
      }}
    >
      {/* A soft band of the picture's colour behind the top of the dialog; none for a picture whose
            edge is transparent. */}
      {band === null ? null : (
        <div
          aria-hidden
          style={bandStyle}
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[84px] bg-[linear-gradient(180deg,color-mix(in_srgb,var(--new-bot-band)_46%,transparent),transparent)] dark:bg-[linear-gradient(180deg,color-mix(in_srgb,var(--new-bot-band)_26%,transparent),transparent)]"
        />
      )}
      <DialogHeader>
        <DialogTitle>{t('bots.new.title', 'New bot')}</DialogTitle>
        {shownOrigin ? <DialogDescription>{shownOrigin}</DialogDescription> : null}
      </DialogHeader>
      {children}
    </DialogContent>
  )
}
