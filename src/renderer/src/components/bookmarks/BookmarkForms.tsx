import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { BookmarkPage } from '../../../../shared/project/bookmarks/bookmark-contract'

export function BookmarkSelect({
  label,
  value,
  choices,
  onChange
}: {
  label: string
  value: string
  choices: { value: string; label: string }[]
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full" aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function BookmarkForm({
  children,
  onSave,
  onCancel
}: {
  children: ReactNode
  onSave: (data: FormData) => Promise<void>
  onCancel?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (pending) {
      return
    }
    const data = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      await onSave(data)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t('bookmarks.saveFailed', 'The change could not be saved.')
      )
    }
    setPending(false)
  }

  return (
    <form className="grid gap-3 rounded-md border p-3" onSubmit={(event) => void submit(event)}>
      {children}
      {error ? (
        <p role="alert" className="break-words text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {t('bookmarks.save', 'Save')}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            {t('bookmarks.cancel', 'Cancel')}
          </Button>
        ) : null}
      </div>
    </form>
  )
}

export function BookmarkField({
  label,
  name,
  defaultValue,
  type = 'text',
  required = false,
  maxLength
}: {
  label: string
  name: string
  defaultValue?: string
  type?: 'text' | 'url'
  required?: boolean
  maxLength: number
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue}
        required={required}
        maxLength={maxLength}
      />
    </div>
  )
}

export function BookmarkPageFields({ page }: { page?: BookmarkPage }): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <BookmarkField
        label={t('bookmarks.title', 'Title')}
        name="title"
        defaultValue={page?.title}
        maxLength={256}
        required
      />
      <BookmarkField
        label={t('bookmarks.url', 'URL')}
        name="url"
        defaultValue={page?.url}
        maxLength={2048}
        type="url"
        required
      />
    </>
  )
}

export function bookmarkField(data: FormData, name: string): string {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

export function bookmarkPageFields(data: FormData): BookmarkPage {
  return { title: bookmarkField(data, 'title'), url: bookmarkField(data, 'url') }
}
