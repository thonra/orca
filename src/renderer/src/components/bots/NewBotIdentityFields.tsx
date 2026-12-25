// @protected-copy scope=file
import { useId, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { ImeInput } from '@/lib/text-input/ime/ime-text-field'
import { BOT_NAME_MAX_LENGTH } from '../../../../shared/bot-types'
import { NewBotPictureButton } from './avatars/NewBotPictureButton'
import { NewBotPurposeField } from './create/NewBotPurposeField'
import { BARE_HEADING_CLASS, FIELD_ERROR } from './create/new-bot-bare-fields'

export function NewBotIdentityFields({
  nameRef,
  name,
  nameInvalid,
  changeName,
  pictureButton,
  purpose,
  smartTrigger
}: {
  nameRef: RefObject<HTMLInputElement | null>
  name: string
  nameInvalid: boolean
  changeName: (name: string) => void
  pictureButton: Omit<ComponentProps<typeof NewBotPictureButton>, 'children'>
  purpose: ComponentProps<typeof NewBotPurposeField> | null
  smartTrigger?: ReactNode
}) {
  const t = useTranslate()
  const nameErrorId = useId()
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
          aria-invalid={nameInvalid || undefined}
          aria-describedby={nameInvalid ? nameErrorId : undefined}
          autoComplete="off"
          spellCheck={false}
          value={name}
          maxLength={BOT_NAME_MAX_LENGTH}
          placeholder={t('bots.new.name', 'Name')}
          onChange={(event) => changeName(event.target.value)}
        />
        {nameInvalid ? (
          <p id={nameErrorId} role="alert" className={FIELD_ERROR}>
            {t('bots.new.validation.addName', 'Add a name')}
          </p>
        ) : null}
      </NewBotPictureButton>
      {purpose && <NewBotPurposeField {...purpose} />}
      {smartTrigger}
    </div>
  )
}
