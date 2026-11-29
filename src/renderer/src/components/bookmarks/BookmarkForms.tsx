import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode
} from 'react'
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
import {
  isBookmarkSlackChannel,
  webBookmarkUrl,
  type BookmarkPage
} from '../../../../shared/project/bookmarks/bookmark-contract'

const BookmarkFieldError = createContext<{ name: string; message: string } | null>(null)

export function cancelActiveBookmarkEditor(event: KeyboardEvent): void {
  const cancel = document.activeElement
    ?.closest('form')
    ?.querySelector<HTMLButtonElement>('[data-bookmark-editor-cancel]')
  if (cancel && !cancel.disabled) {
    event.preventDefault()
    cancel.click()
  }
}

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
  const [fieldError, setFieldError] = useState<{ name: string; message: string } | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    formRef.current?.querySelector<HTMLElement>('input, textarea, [role="combobox"]')?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus()
      }
    }
  }, [])
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (pending) {
      return
    }
    const form = event.currentTarget
    const data = new FormData(form)
    const url = data.get('url')
    const channel = data.get('channel')
    const invalid =
      typeof url === 'string' && !webBookmarkUrl(url)
        ? {
            name: 'url',
            message: t('bookmarks.invalidUrl', 'Enter an HTTP or HTTPS URL without credentials.')
          }
        : typeof channel === 'string' && !isBookmarkSlackChannel(channel)
          ? {
              name: 'channel',
              message: t('bookmarks.invalidSlack', 'Enter a Slack channel ID or permalink.')
            }
          : null
    setFieldError(invalid)
    if (invalid) {
      const field = form.elements.namedItem(invalid.name)
      if (field instanceof HTMLElement) {
        field.focus()
      }
      return
    }
    setPending(true)
    setError('')
    try {
      await onSave(data)
    } catch (cause) {
      console.error('[bookmarks] Could not save the requested change', cause)
      setError(t('bookmarks.saveFailed', 'The change could not be saved.'))
    }
    setPending(false)
  }

  return (
    <form
      className="grid gap-3 rounded-md border p-3"
      ref={formRef}
      onSubmit={(event) => void submit(event)}
      onChange={(event) => {
        if (event.target instanceof HTMLInputElement && event.target.name === fieldError?.name) {
          setFieldError(null)
        }
      }}
    >
      <BookmarkFieldError.Provider value={fieldError}>{children}</BookmarkFieldError.Provider>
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
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-bookmark-editor-cancel
            onClick={onCancel}
          >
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
  const validation = useContext(BookmarkFieldError)
  const error = validation?.name === name ? validation.message : null
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type="text"
        inputMode={type === 'url' ? 'url' : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        defaultValue={defaultValue}
        required={required}
        maxLength={maxLength}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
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
