// @protected-copy scope=file
import type { ComponentProps, ReactNode, RefObject } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import { BOT_NAME_MAX_LENGTH, type Bot } from '../../../../shared/bot-types'
import { NewBotPictureButton } from './avatars/NewBotPictureButton'
import { BotNameSuggestion } from './create/NewBotDialogFooter'
import { NewBotPurposeField } from './create/NewBotPurposeField'
import { BARE_HEADING_CLASS } from './create/new-bot-bare-fields'
import type { useBotNameError } from './create/use-bot-name-error'
import { freeBotName } from './sharing/new-bot-from-share'

export function NewBotIdentityFields({
  nameRef,
  name,
  nameField,
  offerFreeName,
  hostBots,
  changeName,
  pictureButton,
  purpose,
  smartTrigger
}: {
  nameRef: RefObject<HTMLInputElement | null>
  name: string
  nameField: ReturnType<typeof useBotNameError>
  /** Whether a taken name comes with a free one to use instead. */
  offerFreeName: boolean
  hostBots: readonly Bot[]
  changeName: (name: string) => void
  pictureButton: Omit<ComponentProps<typeof NewBotPictureButton>, 'children'>
  purpose: ComponentProps<typeof NewBotPurposeField> | null
  smartTrigger?: ReactNode
}) {
  const t = useTranslate()
  return (
    <div className="space-y-3 pt-1">
      <NewBotPictureButton {...pictureButton}>
        <ImeInput
          ref={nameRef}
          className={cn(
            BARE_HEADING_CLASS,
            'aria-invalid:px-2 aria-invalid:ring-1 aria-invalid:ring-destructive aria-invalid:outline-destructive'
          )}
          aria-label={t('bots.new.name', 'Name')}
          {...nameField.props}
          autoComplete="off"
          spellCheck={false}
          value={name}
          maxLength={BOT_NAME_MAX_LENGTH}
          placeholder={t('bots.new.name', 'Name')}
          onChange={(event) => changeName(event.target.value)}
        />
        {nameField.hint}
        {nameField.taken && offerFreeName ? (
          <BotNameSuggestion
            name={freeBotName(name.trim(), [{ name: name.trim() }, ...hostBots])}
            onUse={changeName}
          />
        ) : null}
      </NewBotPictureButton>
      {purpose && <NewBotPurposeField {...purpose} />}
      {smartTrigger}
    </div>
  )
}
