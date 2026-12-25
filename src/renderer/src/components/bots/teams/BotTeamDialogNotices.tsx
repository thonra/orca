// @protected-copy scope=file
import { useDeferredValue, useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import type { BotTeamPresetConfig } from '../../../../../shared/bots/bot-team-library'
import { teamCredentialMentions } from '../../../../../shared/bots/bot-team-texts'
import { botTeamErrorText, credentialPlaceLabel } from './bot-team-credential-copy'

/** Lists the text that names a credential, for the owner to check. It never stops them. */
function CredentialReminder({ config }: { config: BotTeamPresetConfig }): React.JSX.Element | null {
  const t = useTranslate()
  const settled = useDeferredValue(config)
  const places = useMemo(() => teamCredentialMentions(settled), [settled])
  if (!places.length) {
    return null
  }
  return (
    <div role="status" className="grid gap-1 text-xs text-muted-foreground">
      <p>
        {t(
          'bots.teams.credentialReminder',
          'This text mentions credentials. Check that it holds no real ones, then continue.'
        )}
      </p>
      <ul className="max-h-24 list-disc overflow-y-auto ps-4 scrollbar-sleek wrap-anywhere">
        {places.map((place) => (
          <li key={JSON.stringify(place)}>{credentialPlaceLabel(place, t)}</li>
        ))}
      </ul>
    </div>
  )
}

/** What the team dialog says above its buttons. */
export function BotTeamDialogNotices({
  config,
  error
}: {
  config: BotTeamPresetConfig | undefined
  error: string | null
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {config ? <CredentialReminder config={config} /> : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {botTeamErrorText(error, t)}
        </p>
      ) : null}
    </>
  )
}
