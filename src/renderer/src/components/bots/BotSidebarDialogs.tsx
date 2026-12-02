import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { BotProjectGroupFilter } from '../../../../shared/bots/bot-project-groups'
import {
  LazyBotGroupMembersDialog,
  LazyBotTeamDeploymentDialog,
  LazyImportBotDialog,
  LazyNewBotDialog
} from './lazy-bot-dialogs'

export function BotSidebarDialogs({
  newBotOpen,
  setNewBotOpen,
  importOpen,
  setImportOpen,
  editingGroup,
  setEditingGroup,
  snapshotGroupId,
  setSnapshotGroupId,
  projectFilter,
  onOpenBot
}: {
  newBotOpen: boolean
  setNewBotOpen: (open: boolean) => void
  importOpen: boolean
  setImportOpen: (open: boolean) => void
  editingGroup: BotGroup | 'new' | null
  setEditingGroup: (group: null) => void
  snapshotGroupId: string | null
  setSnapshotGroupId: (groupId: null) => void
  projectFilter: BotProjectGroupFilter
  onOpenBot: () => void
}): React.JSX.Element {
  return (
    <>
      {newBotOpen ? (
        <LazyNewBotDialog
          open={newBotOpen}
          onOpenChange={setNewBotOpen}
          onCreated={onOpenBot}
          initialProjectGroup={typeof projectFilter === 'object' ? projectFilter : undefined}
          onImport={() => setImportOpen(true)}
        />
      ) : null}
      {importOpen ? (
        <LazyImportBotDialog open={importOpen} onOpenChange={setImportOpen} onCreated={onOpenBot} />
      ) : null}
      {editingGroup ? (
        <LazyBotGroupMembersDialog
          group={editingGroup === 'new' ? undefined : editingGroup}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}
      {snapshotGroupId ? (
        <LazyBotTeamDeploymentDialog
          initialGroupId={snapshotGroupId}
          onClose={() => setSnapshotGroupId(null)}
        />
      ) : null}
    </>
  )
}
