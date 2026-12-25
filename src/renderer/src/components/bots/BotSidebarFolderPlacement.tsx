import React from 'react'
import { FolderMinus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** Indents a row that sits in a bot folder; any other row is itself. */
export function inBotFolder(
  folder: { id: string } | null | undefined,
  child: React.ReactNode
): React.ReactNode {
  return folder ? (
    <div data-bot-parent-folder={folder.id} className="pl-3">
      {child}
    </div>
  ) : (
    child
  )
}

/** Shown while a foldered row is dragged: dropping here takes it out of its folder. */
export function BotNoFolderDropZone(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      data-bot-no-folder=""
      className="sticky bottom-0 z-10 flex h-8 shrink-0 items-center justify-center gap-2 rounded-md border border-dashed border-worktree-sidebar-border bg-worktree-sidebar text-sm text-worktree-sidebar-foreground"
    >
      <FolderMinus className="size-4" />
      {t('bots.folders.none', 'No folder')}
    </div>
  )
}
