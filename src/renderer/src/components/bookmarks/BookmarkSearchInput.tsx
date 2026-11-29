import type { RefObject } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

export function BookmarkSearchInput({
  inputRef,
  resultsRef,
  query,
  onChange,
  compact = false
}: {
  inputRef: RefObject<HTMLInputElement | null>
  resultsRef: RefObject<HTMLUListElement | null>
  query: string
  onChange: (query: string) => void
  compact?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-s-3 top-1/2 -translate-y-1/2 text-muted-foreground',
          compact ? 'size-3' : 'size-4'
        )}
      />
      <Input
        ref={inputRef}
        type="search"
        inset="leadingIcon"
        density={compact ? 'compact' : 'default'}
        aria-label={t('bookmarks.search', 'Search bookmarks')}
        placeholder={t('bookmarks.globalSearchPlaceholder', 'Search title, URL, or folder')}
        value={query}
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
            const firstResult = resultsRef.current?.querySelector('button')
            if (firstResult) {
              event.preventDefault()
              firstResult.focus()
            }
          }
        }}
      />
    </div>
  )
}
