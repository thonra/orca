import { useState } from 'react'
import { PencilLine, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { RenameWorkspaceTabsDialog } from '@/components/right-sidebar/browser-tabs/RenameWorkspaceTabsDialog'
import { readOrganizerTabs } from '@/lib/workspace/tabs/close/workspace-inactive-tabs'
import {
  isCurrentTabNamingOwner,
  readTabNamingCandidates,
  type TabNamingOwner
} from '@/lib/workspace/tabs/workspace-tab-naming-candidates'
import { renameBotGroupRoom } from '@/lib/bot-group-room-rename'
import { useAppStore } from '@/store'
import { CloseInactiveTabsDialog } from './CloseInactiveTabsDialog'

export function WorkspaceTabOrganizer({
  owner,
  onClose,
  returnFocus
}: {
  owner: TabNamingOwner
  onClose: () => void
  returnFocus: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [action, setAction] = useState<'rename' | 'close' | null>(null)
  if (action === 'rename') {
    const { counts, roomLabels } = readRenameInputs(owner)
    return (
      <RenameWorkspaceTabsDialog
        owner={owner}
        counts={counts}
        treePageCount={counts.web}
        showTreeScope={false}
        editableSuggestions
        roomLabels={roomLabels}
        onClose={onClose}
        returnFocus={returnFocus}
      />
    )
  }
  if (action === 'close') {
    return <CloseInactiveTabsDialog owner={owner} onClose={onClose} returnFocus={returnFocus} />
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <DialogContent
        size="compact"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('workspace.tabOrganizer.title', 'Organize tabs')}</DialogTitle>
          <DialogDescription>{owner.workspaceName}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button variant="outline" className="justify-start" onClick={() => setAction('rename')}>
            <PencilLine className="size-4" aria-hidden />
            {t('browser.tabActions.rename', 'Rename tabs')}
          </Button>
          <Button variant="outline" className="justify-start" onClick={() => setAction('close')}>
            <X className="size-4" aria-hidden />
            {t('workspace.tabOrganizer.closeInactive', 'Close inactive tabs')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function readRenameInputs(owner: TabNamingOwner) {
  const counts = { agent: 0, terminal: 0, web: 0 }
  for (const candidate of readTabNamingCandidates(
    owner,
    new Set(['agent', 'terminal', 'web']),
    'workspace'
  )) {
    counts[candidate.kind]++
  }
  const roomLabels = readOrganizerTabs(useAppStore.getState(), owner)
    .filter((tab) => tab.contentType === 'room')
    .map((tab) => ({
      id: tab.id,
      title: tab.customLabel ?? tab.label,
      apply: async (name: string, signal: AbortSignal) => {
        if (signal.aborted || !isCurrentTabNamingOwner(owner)) {
          return false
        }
        const live = readOrganizerTabs(useAppStore.getState(), owner).find(
          ({ id }) => id === tab.id
        )
        if (
          !live ||
          live.contentType !== 'room' ||
          live.entityId !== tab.entityId ||
          live.createdAt !== tab.createdAt ||
          live.label !== tab.label ||
          live.customLabel !== tab.customLabel
        ) {
          return false
        }
        await renameBotGroupRoom(tab.entityId, name, tab.customLabel ?? tab.label)
        return true
      }
    }))
  return { counts, roomLabels }
}
