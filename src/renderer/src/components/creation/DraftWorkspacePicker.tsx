import { useMemo } from 'react'
import { WorkspaceCombobox } from '@/components/automations/authoring/WorkspaceCombobox'
import { basename } from '@/lib/path'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { folderWorkspaceToWorktree } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { isWslUncPath } from '../../../../shared/file-access/wsl-paths'
import type { Worktree } from '../../../../shared/worktree/types'
import type { DraftWorkspace } from '../../../../shared/text-generation/draft-generation'

function localRow(row: Worktree): boolean {
  return (
    row.hostId === LOCAL_EXECUTION_HOST_ID &&
    !row.isArchived &&
    !row.removing &&
    !isWslUncPath(row.path)
  )
}

export function DraftWorkspacePicker({
  chosen,
  disabled,
  onChoose
}: {
  chosen: DraftWorkspace | undefined
  disabled: boolean
  onChoose: (next: DraftWorkspace) => void
}) {
  const t = useTranslate()
  const worktrees = useAppStoreFields(['worktreesByRepo'], selectWorktreesByRepo)
  const folders = useAppStoreFields(['folderWorkspaces'], selectFolderWorkspaces)
  const { rows, byId } = useMemo(() => {
    const options = new Map<string, { row: Worktree; scope: DraftWorkspace }>()
    for (const row of Object.values(worktrees ?? {}).flat()) {
      if (localRow(row) && row.identity?.executionHostId === LOCAL_EXECUTION_HOST_ID) {
        options.set(row.id, {
          row: row.isMainWorktree
            ? { ...row, displayName: `${basename(row.path)} · ${row.displayName}` }
            : row,
          scope: { kind: 'worktree', instanceId: row.identity.instanceId, permission: 'ask' }
        })
      }
    }
    for (const folder of folders ?? []) {
      const row = folderWorkspaceToWorktree(folder)
      if (localRow(row)) {
        options.set(row.id, {
          row,
          scope: { kind: 'folder', instanceId: folder.id, permission: 'ask' }
        })
      }
    }
    const names = new Map<string, number>()
    for (const { row } of options.values()) {
      names.set(row.displayName, (names.get(row.displayName) ?? 0) + 1)
    }
    const rows = [...options.values()].map(({ row }) =>
      (names.get(row.displayName) ?? 0) > 1
        ? { ...row, displayName: `${row.displayName} · ${row.path}` }
        : row
    )
    return { rows, byId: options }
  }, [worktrees, folders])
  const value =
    [...byId.entries()].find(
      ([, { scope }]) => scope.kind === chosen?.kind && scope.instanceId === chosen.instanceId
    )?.[0] ?? ''
  return (
    <div role="group" aria-label={t('smartDraft.workspace', 'Drafting workspace')}>
      <WorkspaceCombobox
        worktrees={rows}
        value={value}
        disabled={disabled}
        onValueChange={(id) => {
          const selected = byId.get(id)?.scope
          if (selected) {
            onChoose(selected)
          }
        }}
        triggerClassName="w-full min-w-0"
      />
    </div>
  )
}
