import React from 'react'
import { openBookmarkInformation } from '@/components/bookmarks/bookmark-state'
import { isSecondaryAppWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { FolderOpen, Info, Layers, Pencil, RefreshCw } from 'lucide-react'
import { ContextMenuContent, ContextMenuItem } from '@/components/ui/context-menu'
import { toast } from 'sonner'
import { DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { applyMultiRepoProjectUpgradeResult } from '@/lib/workspace/project-group-upgrade'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { useTranslate } from '@/i18n/use-translate'
import { getProjectGroupDefaultWorkingDirectory } from '../../../../../../shared/project/groups/project-groups'
import type { ProjectGroup } from '../../../../../../shared/project/groups/project-group-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { getFolderProjectGroupRefreshHandler } from './project-group-folder-refresh'
import { stopRepoHeaderMenuEvent } from './header-event-guards'

export type ProjectGroupHeaderMenuActions = {
  group: ProjectGroup
  onRefresh?: (group: ProjectGroup) => void
  onEdit: (group: ProjectGroup, focusWorkingDirectory?: boolean) => void
  onDelete: (groupId: string, groupName: string, hostId?: ExecutionHostId) => void
}

// Menu portals still bubble through the header, where the same events can drag or collapse it.
const MENU_EVENT_GUARDS = {
  onPointerDown: stopRepoHeaderMenuEvent,
  onMouseDown: stopRepoHeaderMenuEvent,
  onPointerUp: stopRepoHeaderMenuEvent,
  onMouseUp: stopRepoHeaderMenuEvent,
  onClick: stopRepoHeaderMenuEvent,
  onKeyDown: stopRepoHeaderMenuEvent
}

export function ProjectGroupHeaderMenuContent({
  actions,
  context = false
}: {
  actions: ProjectGroupHeaderMenuActions
  context?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { group, onEdit, onDelete } = actions
  const MenuItem = context ? ContextMenuItem : DropdownMenuItem
  const onRefresh = getFolderProjectGroupRefreshHandler(group, actions.onRefresh)
  const canUpgradeToMultiRepo = Boolean(
    group.createdFrom === 'folder-scan' &&
    group.parentPath &&
    !group.parentGroupId &&
    !group.connectionId &&
    getRepoExecutionHostId(group) === LOCAL_EXECUTION_HOST_ID
  )
  const handleUpgrade = (): void => {
    void window.api.projectGroups
      .upgradeToMultiRepoProject({ groupId: group.id })
      .then(async (result) => {
        if (result.upgraded) {
          await applyMultiRepoProjectUpgradeResult(result)
          if (result.sessionRekeyFailed) {
            toast.warning(
              t(
                'settings.projectGroup.upgradedToMultiRepoSessionRekeyWarning',
                'Upgraded "{{name}}" to a Multi-Repo Project, but existing chats could not be re-linked yet. Restart Orca to finish linking them.',
                { name: group.name }
              )
            )
          } else {
            toast.success(
              t(
                'settings.projectGroup.upgradedToMultiRepo',
                'Upgraded "{{name}}" to a Multi-Repo Project',
                { name: group.name }
              )
            )
          }
        }
      })
      .catch((error: unknown) => {
        toast.error(readIpcErrorDetail(error) ?? String(error))
      })
  }
  const items = (
    <>
      {canUpgradeToMultiRepo ? (
        <MenuItem onSelect={handleUpgrade}>
          <Layers className="size-3.5" />
          {t('settings.projectGroup.upgradeButton', 'Upgrade to Multi-Repo Project')}
        </MenuItem>
      ) : null}
      {onRefresh ? (
        <MenuItem onSelect={onRefresh}>
          <RefreshCw className="size-3.5" />
          {t('auto.components.sidebar.WorktreeList.refreshProjectGroup', 'Refresh projects')}
        </MenuItem>
      ) : null}
      {window.api?.bookmarks ? (
        <MenuItem
          onSelect={() => openBookmarkInformation({ kind: 'group', id: group.id }, group.name)}
        >
          <Info className="size-3.5" />
          {t('bookmarks.groupInfo', 'Group Info')}
        </MenuItem>
      ) : null}
      <MenuItem onSelect={() => onEdit(group)}>
        <Pencil className="size-3.5" />
        {t('auto.components.sidebar.WorktreeList.editProjectGroup', 'Edit Group…')}
      </MenuItem>
      {!getProjectGroupDefaultWorkingDirectory(group) ? (
        <MenuItem onSelect={() => onEdit(group, true)}>
          <FolderOpen className="size-3.5" />
          {t(
            'auto.components.sidebar.WorktreeList.setProjectGroupWorkingDirectory',
            'Set working directory…'
          )}
        </MenuItem>
      ) : null}
      {/* Another window may show only some of the group's projects. */}
      {!isSecondaryAppWindow() && (
        <MenuItem
          variant="destructive"
          onSelect={() => onDelete(group.id, group.name, getRepoExecutionHostId(group))}
        >
          {t('auto.components.sidebar.WorktreeList.902115cdbe', 'Delete group')}
        </MenuItem>
      )}
    </>
  )
  return context ? (
    <ContextMenuContent {...MENU_EVENT_GUARDS}>{items}</ContextMenuContent>
  ) : (
    <DropdownMenuContent align="end" side="bottom" sideOffset={6} {...MENU_EVENT_GUARDS}>
      {items}
    </DropdownMenuContent>
  )
}
