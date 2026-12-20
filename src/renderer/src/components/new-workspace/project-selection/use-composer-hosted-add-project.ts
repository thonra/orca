import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react'
import type { AddRepoDialogEntryRequest } from '@/components/sidebar/project-admission/dialog/add-repo-dialog-types'
import type { AddRepoDialogHostedController } from '@/components/sidebar/project-admission/host-selection/use-add-repo-hosted-controller'
import { useLatestHandler } from '@/lib/use-latest-handler'

type AddProjectAttempt = { entryRequest: AddRepoDialogEntryRequest | null }

/** Layer Add Project over the composer without unmounting its typed draft or clone/scan work. */
export function useComposerHostedAddProject({
  nameInputRef,
  keepFolderWorkspaceTarget,
  defaultHostId,
  selectAddedProjectRepo,
  selectAddedProjectGroup
}: {
  nameInputRef?: RefObject<HTMLInputElement | null>
  keepFolderWorkspaceTarget?: boolean
  defaultHostId?: ExecutionHostId | null
  selectAddedProjectRepo: (repoId: string) => void
  selectAddedProjectGroup: (projectGroupId: string) => boolean | Promise<boolean>
}): {
  addProjectOpen: boolean
  addProjectMounted: boolean
  nestedDialogCount: number
  addProjectController: AddRepoDialogHostedController
  handleNestedDialogOpenChange: (nextOpen: boolean) => void
  handleOpenAddProject: () => void
  handleOpenAddProjectEntryRequest: (request: AddRepoDialogEntryRequest) => void
  preserveTargetOnChange: <Value>(onChange: (value: Value) => void) => (value: Value) => void
} {
  const [addProjectOpen, setAddProjectOpen] = useState(false)
  const [addProjectAttempt, setAddProjectAttempt] = useState<AddProjectAttempt | null>(null)
  const autoSelectAttemptRef = useRef<AddProjectAttempt | null>(null)
  const [nestedDialogCount, setNestedDialogCount] = useState(0)

  const handleNestedDialogOpenChange = useCallback((nextOpen: boolean): void => {
    setNestedDialogCount((count) => Math.max(0, count + (nextOpen ? 1 : -1)))
  }, [])

  const preserveTargetOnChange = useCallback(
    <Value>(onChange: (value: Value) => void) =>
      (value: Value): void => {
        autoSelectAttemptRef.current = null
        onChange(value)
      },
    []
  )
  const handleOpenAddProjectEntryRequest = useCallback(
    (entryRequest: AddRepoDialogEntryRequest | null): void => {
      const attempt = { entryRequest }
      autoSelectAttemptRef.current = keepFolderWorkspaceTarget ? null : attempt
      setAddProjectAttempt(attempt)
      setAddProjectOpen(true)
    },
    [keepFolderWorkspaceTarget]
  )
  const handleOpenAddProject = useCallback((): void => {
    handleOpenAddProjectEntryRequest(null)
  }, [handleOpenAddProjectEntryRequest])

  const getAutoSelectActions = useLatestHandler((attempt: AddProjectAttempt | null) =>
    attempt && attempt === autoSelectAttemptRef.current && !keepFolderWorkspaceTarget
      ? { selectAddedProjectRepo, selectAddedProjectGroup }
      : null
  )

  const handleAddProjectCloseAutoFocus = useCallback(
    (event: Event): void => {
      // After Add Project, focus the name field; Radix's original combobox row may be unmounted.
      event.preventDefault()
      nameInputRef?.current?.focus()
    },
    [nameInputRef]
  )

  const addProjectController = useMemo<AddRepoDialogHostedController>(
    () => ({
      open: addProjectOpen,
      onOpenChange: setAddProjectOpen,
      defaultHostId,
      entryRequest: addProjectAttempt?.entryRequest ?? null,
      onProjectAdded: (repoId) => {
        getAutoSelectActions(addProjectAttempt)?.selectAddedProjectRepo(repoId)
        // Direct local folder picks never open a dialog surface, so focus the name field explicitly too.
        requestAnimationFrame(() => nameInputRef?.current?.focus())
      },
      onProjectGroupImported: (groupId) =>
        getAutoSelectActions(addProjectAttempt)?.selectAddedProjectGroup(groupId) ?? false,
      onCloseAutoFocus: handleAddProjectCloseAutoFocus
    }),
    [
      addProjectAttempt,
      addProjectOpen,
      getAutoSelectActions,
      defaultHostId,
      handleAddProjectCloseAutoFocus,
      nameInputRef
    ]
  )

  return {
    addProjectOpen,
    addProjectMounted: addProjectAttempt !== null,
    nestedDialogCount,
    addProjectController,
    handleNestedDialogOpenChange,
    handleOpenAddProject,
    handleOpenAddProjectEntryRequest,
    preserveTargetOnChange
  }
}
