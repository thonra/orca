import { useId } from 'react'
import { ChevronDown } from 'lucide-react'
import StatusIndicator from '@/components/sidebar/workspace-card/surface/StatusIndicator'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getWorktreeStatusLabel } from '@/lib/workspace/activity/worktree-status'
import type { WorktreeStatus } from '../../../../shared/worktree/row-display/worktree-status-rollup'
import { FOLD_TOGGLE_CLASS } from './BotChatRowControls'

export function BotSidebarFoldToggle({
  name,
  folded,
  controls,
  alwaysShowChevron = false,
  mark,
  onToggle
}: {
  name: string
  folded: boolean
  controls?: string
  alwaysShowChevron?: boolean
  mark: WorktreeStatus | null
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const statusId = useId()
  const label = folded
    ? t('bots.chats.unfold', 'Unfold {{name}}', { name })
    : t('bots.chats.fold', 'Fold {{name}}', { name })
  return (
    <button
      type="button"
      className={cn(
        FOLD_TOGGLE_CLASS,
        // Cancel the row padding so the strip spans its full height and right edge.
        '-mt-1.25 -mr-1.5 -mb-1.25 min-w-10 gap-0.5 self-stretch rounded-none px-1.5 text-xs tabular-nums',
        'focus-visible:ring-2 focus-visible:ring-inset',
        'can-hover:pointer-fine:@max-[15rem]/bot-row:min-w-6 can-hover:pointer-fine:@max-[15rem]/bot-row:px-1'
      )}
      aria-label={label}
      aria-controls={controls}
      aria-describedby={mark === 'working' ? statusId : undefined}
      aria-expanded={!folded}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {mark === 'working' ? (
        <span id={statusId} className="sr-only">
          {getWorktreeStatusLabel(mark)}
        </span>
      ) : null}
      {mark ? <StatusIndicator status={mark} showTooltip={false} /> : null}
      <span className="flex size-4 items-center justify-center">
        <ChevronDown
          aria-hidden
          className={cn(
            'size-3.5 transition-transform motion-reduce:transition-none',
            folded && '-rotate-90',
            !folded &&
              !alwaysShowChevron &&
              "can-hover:opacity-0 group-hover/bot-row:opacity-100 [[class~='group/bot-row']:has(:focus-visible)_&]:opacity-100"
          )}
        />
      </span>
    </button>
  )
}
