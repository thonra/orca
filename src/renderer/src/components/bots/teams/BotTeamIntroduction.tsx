// @protected-copy scope=file
import { useTranslate } from '@/i18n/use-translate'

export function BotTeamIntroduction({ note }: { note: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <section className="grid gap-1">
      <h3 className="text-sm font-medium">{t('bots.teams.intro', 'Introduction note')}</h3>
      <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{note}</p>
    </section>
  )
}
