import { SmartDraftTrigger } from '@/components/creation/SmartDraftTrigger'
import { useTranslate } from '@/i18n/use-translate'
import type { useNewBotSmartCreation } from './use-new-bot-smart-creation'

type SmartCreation = ReturnType<typeof useNewBotSmartCreation>

export function NewBotSmartTrigger({
  open,
  setTrigger,
  toggle
}: {
  open: boolean
  setTrigger: (node: HTMLButtonElement | null) => void
  toggle: () => void
}) {
  return <SmartDraftTrigger ref={setTrigger} aria-expanded={open} onClick={toggle} />
}

export function NewBotSmartStatus({
  smart,
  submitted
}: {
  smart: SmartCreation
  submitted: boolean
}) {
  const t = useTranslate()
  if (smart.retrying) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t('bots.new.smart.retrySameHost', 'Retry checks the original computer for this creation.')}
      </p>
    )
  }
  if (smart.unsupported) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t(
          'bots.new.smart.hostFallback',
          'Choose a computer that supports this draft, or discard it to create manually.'
        )}
      </p>
    )
  }
  return smart.invalid && submitted ? (
    <p role="alert" className="text-xs text-destructive">
      {t('bots.new.smart.required', 'Add an identity and initial SOUL.md.')}
    </p>
  ) : null
}
