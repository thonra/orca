import React, { useState } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import {
  LazyBotTeamDeploymentDialog,
  LazyBotGroupMembersDialog,
  LazyBotCreationDialog
} from './create/lazy-bot-dialogs'
import type { SidebarBotsSectionProps } from './SidebarBotsSection'

export function useBotSidebarDialogs() {
  const [creation, setCreation] = useState<'new' | 'import' | null>(null)
  const [snapshotGroupId, setSnapshotGroupId] = useState<string | null>(null)
  const [editingGroup, setEditingGroup] = useState<BotGroup | 'new' | null>(null)
  return {
    creation,
    setCreation,
    snapshotGroupId,
    setSnapshotGroupId,
    editingGroup,
    setEditingGroup
  }
}

export function BotSidebarDialogs({
  dialogs,
  windowBots,
  onOpenBot
}: {
  dialogs: ReturnType<typeof useBotSidebarDialogs>
  /** The bots of a window-scoped list, which a new group there picks from. */
  windowBots: readonly Bot[] | undefined
  onOpenBot: SidebarBotsSectionProps['onOpenBot']
}): React.JSX.Element {
  const { creation, setCreation, snapshotGroupId, setSnapshotGroupId } = dialogs
  const { editingGroup, setEditingGroup } = dialogs
  return (
    <>
      {creation ? (
        <LazyBotCreationDialog
          mode={creation}
          onClose={() => setCreation(null)}
          onCreated={onOpenBot}
          onImport={() => setCreation('import')}
        />
      ) : null}
      {snapshotGroupId && (
        <LazyBotTeamDeploymentDialog
          initialGroupId={snapshotGroupId}
          onClose={() => setSnapshotGroupId(null)}
        />
      )}
      {editingGroup ? (
        <LazyBotGroupMembersDialog
          group={editingGroup === 'new' ? undefined : editingGroup}
          availableBots={editingGroup === 'new' ? windowBots : undefined}
          onClose={() => setEditingGroup(null)}
        />
      ) : null}
    </>
  )
}
