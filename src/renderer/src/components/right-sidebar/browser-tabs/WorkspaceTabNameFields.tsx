import { ArrowRight } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'

export function WorkspaceRoomNameField({
  title,
  name,
  onChange
}: {
  title: string
  name: string
  onChange(name: string): void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <li className="grid gap-1 px-3 py-2 text-sm">
      <p className="break-words text-muted-foreground">{title}</p>
      <Input
        aria-label={t('workspace.tabOrganizer.roomName', 'New room name for {{title}}', { title })}
        value={name}
        onChange={(event) => onChange(event.target.value)}
      />
    </li>
  )
}

export function WorkspaceTabNameField({
  title,
  name,
  editable,
  onChange
}: {
  title: string
  name: string | undefined
  editable: boolean
  onChange(name: string): void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="break-words text-muted-foreground">{title}</span>
      {name !== undefined ? (
        <>
          <ArrowRight className="size-3 shrink-0 rtl:rotate-180" aria-hidden />
          {editable ? (
            <Input
              className="min-w-32 flex-1"
              aria-label={t('workspace.tabOrganizer.suggestedName', 'New name for {{title}}', {
                title
              })}
              value={name}
              onChange={(event) => onChange(event.target.value)}
            />
          ) : (
            <span className="break-words font-medium">{name}</span>
          )}
        </>
      ) : null}
    </div>
  )
}
