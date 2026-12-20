import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { FolderSmartComposerControl } from '../folder-smart/FolderSmartComposerControl'
import { useComposerScreenSubmit } from './use-composer-screen-submit'
import { dismissVisibleSparsePresetEditor } from '@/components/sparse/sparse-preset-draft'
import { hasComposerModalUnsavedDraft, type ComposerModalData } from './composer-modal-data'
import { offerComposerModalRecovery } from './composer-modal-recovery'
import React, { Suspense, useCallback, useRef, useState } from 'react'
import {
  useManageHostsSettingsAction,
  useManageProjectsSettingsAction
} from '@/components/new-workspace/type-ahead/manage-settings-navigation'
import {
  AgentSettingsDialog,
  DirectWorkItemSetupDialog,
  HostedAddRepoDialog
} from './composer-lazy-dialogs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import NewWorkspaceComposerCard from '@/components/new-workspace/composer/NewWorkspaceComposerCard'
import { restoreAgentSettingsInvoker } from '@/components/agent/restore-agent-settings-invoker'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { useComposerHostedAddProject } from '../project-selection/use-composer-hosted-add-project'
import { useComposerState } from '@/hooks/useComposerState'
import { useTranslate } from '@/i18n/use-translate'
import { getWorkspaceComposerInitialFocusTarget } from '@/lib/workspace/creation/workspace-composer-initial-focus'
import '@/components/sidebar/workspace-creation/folder/folder-workspace-source-repos'
import { getFolderWorkspacePrimaryActionLabel } from '@/components/sidebar/workspace-creation/folder/folder-workspace-source-selection'
import { useWorkspaceComposerAgent } from './use-workspace-composer-agent'

export default function NewWorkspaceComposerModal(): React.JSX.Element | null {
  const visible = useAppStoreKey('activeModal', (value) => value === 'new-workspace-composer')
  const modalData: ComposerModalData | undefined = useAppStoreKey('modalData')
  const closeModal = appStoreActions.closeModal

  if (!visible) {
    return null
  }
  if (modalData?.directSetup) {
    return (
      <Suspense fallback={null}>
        <DirectWorkItemSetupDialog key={modalData.directSetup.id} request={modalData.directSetup} />
      </Suspense>
    )
  }

  return <ComposerModalBody modalData={modalData ?? {}} onClose={closeModal} />
}

function ComposerModalBody({
  modalData,
  onClose
}: {
  modalData: ComposerModalData
  onClose: () => void
}): React.JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null)
  const submitCancelledRef = useRef(false)
  const handleDismiss = useCallback(() => {
    submitCancelledRef.current = true
    onClose()
  }, [onClose])
  const isSubmissionCancelled = useCallback(() => submitCancelledRef.current, [])

  return (
    <Dialog open onOpenChange={(open) => !open && handleDismiss()}>
      <DialogContent
        ref={dialogRef}
        animate={false}
        className="flex max-h-[min(85vh,720px)] flex-col overflow-hidden sm:max-w-lg"
        onEscapeKeyDown={(event) => {
          if (dismissVisibleSparsePresetEditor(dialogRef.current)) {
            event.preventDefault()
          }
        }}
        onOpenAutoFocus={(event) => {
          // Override Radix’s first-tabbable close button with the name/source field for immediate typing.
          event.preventDefault()
          const content = event.currentTarget as HTMLElement
          getWorkspaceComposerInitialFocusTarget(content)?.focus({ preventScroll: true })
        }}
      >
        <QuickTabBody
          modalData={modalData}
          onClose={onClose}
          isSubmissionCancelled={isSubmissionCancelled}
        />
      </DialogContent>
    </Dialog>
  )
}

function QuickTabBody({
  modalData,
  onClose,
  isSubmissionCancelled
}: {
  modalData: ComposerModalData
  onClose: () => void
  isSubmissionCancelled: () => boolean
}): React.JSX.Element {
  const t = useTranslate()
  const composer = useComposerState({
    initialName: modalData.prefilledName ?? '',
    initialNote: modalData.recovery?.note,
    initialLinkedWorkItem: modalData.linkedWorkItem ?? null,
    initialGitHubWorkItem: modalData.initialGitHubWorkItem ?? null,
    initialTaskSourceContext: modalData.taskSourceContext ?? null,
    initialWorkspaceTarget: modalData.initialWorkspaceTarget ?? null,
    initialRepoId: modalData.initialRepoId,
    initialProjectGroupScope: modalData.initialProjectGroupScope,
    initialEphemeralVmRecipeId: modalData.initialEphemeralVmRecipeId,
    initialProjectGroupId: modalData.initialProjectGroupId,
    initialProjectGroupHostId: modalData.initialProjectGroupHostId,
    initialWorkspaceStatus: modalData.initialWorkspaceStatus,
    initialParentWorktreeId: modalData.initialParentWorktreeId,
    ...(modalData.initialBaseBranch ? { initialBaseBranch: modalData.initialBaseBranch } : {}),
    persistDraft: false,
    onCreated: onClose,
    isSubmissionCancelled,
    ...(modalData.telemetrySource ? { telemetrySource: modalData.telemetrySource } : {}),
    enableIssueAutomation: modalData.enableIssueAutomation === true
  })
  const {
    cardProps,
    folderChildren,
    composerRef,
    onComposerNodeChange,
    nameInputRef,
    submitQuick,
    createDisabled: formDisabled,
    selectAddedProjectRepo,
    selectAddedProjectGroup
  } = composer

  // Layer agent settings over the composer so edits retain the typed workspace/repo selection.
  const [agentSettingsOpen, setAgentSettingsOpen] = useState(false)
  const agentSettingsMounted = useLatchedOpen(agentSettingsOpen)
  const agentSettingsInvoker = useRef<HTMLButtonElement | null>(null)
  const agent = useWorkspaceComposerAgent(cardProps, modalData.recovery, agentSettingsOpen)
  const folderWorkspaceEntry = Boolean(modalData.initialProjectGroupId)
  const isFolderWorkspaceTarget = cardProps.projectOptions.some(
    (option) => option.kind === 'project-group' && option.id === cardProps.selectedProjectId
  )
  const [readingAgentSettings, setReadingAgentSettings] = useState(false)
  const checkingAgentSettings = useRef(false)
  const createDisabled = folderChildren?.parent
    ? cardProps.creating || folderChildren.running
    : formDisabled ||
      readingAgentSettings ||
      !agent.selection.ready ||
      (folderWorkspaceEntry && !isFolderWorkspaceTarget)

  const handleCreate = useCallback(async (): Promise<void> => {
    if (createDisabled || checkingAgentSettings.current) {
      return
    }
    if (folderChildren?.parent) {
      onClose()
      return
    }
    checkingAgentSettings.current = true
    setReadingAgentSettings(agent.override === undefined)
    await agent
      .readSubmissionSelection()
      .then(({ agent: requestedAgent, ...options }) => {
        if (isSubmissionCancelled()) {
          return
        }
        return submitQuick(requestedAgent, {
          ...options,
          onLegacyPreparationFailure: (error) => {
            offerComposerModalRecovery(
              error,
              modalData,
              cardProps,
              agent.pick,
              agent.override,
              isSubmissionCancelled
            )
          }
        })
      })
      .finally(() => {
        checkingAgentSettings.current = false
        setReadingAgentSettings(false)
      })
  }, [
    createDisabled,
    folderChildren?.parent,
    onClose,
    agent,
    isSubmissionCancelled,
    submitQuick,
    modalData,
    cardProps
  ])
  const {
    addProjectOpen,
    addProjectMounted,
    nestedDialogCount,
    addProjectController,
    handleNestedDialogOpenChange,
    handleOpenAddProject,
    handleOpenAddProjectEntryRequest,
    preserveTargetOnChange
  } = useComposerHostedAddProject({
    nameInputRef,
    keepFolderWorkspaceTarget: folderWorkspaceEntry || isFolderWorkspaceTarget,
    selectAddedProjectRepo,
    selectAddedProjectGroup
  })
  const primaryActionLabel = folderChildren?.parent
    ? t('workspace.folderChildren.done', 'Done')
    : folderWorkspaceEntry || isFolderWorkspaceTarget
      ? getFolderWorkspacePrimaryActionLabel(t)
      : cardProps.selectedRepoIsGit
        ? t('auto.components.NewWorkspaceComposerModal.createWorktree', 'Create worktree')
        : t('auto.components.NewWorkspaceComposerModal.createWorkspace', 'Create workspace')

  // Let Radix own Escape for the topmost layer. This dialog auto-focuses input, so page-style blur-first handling swallowed its first Escape.
  const nestedDialogOpen = agentSettingsOpen || addProjectOpen || nestedDialogCount > 0
  useComposerScreenSubmit({
    blocked: nestedDialogOpen,
    composerRef,
    disabled: createDisabled,
    submit: handleCreate
  })

  const [folderSmartDraftDirty, setFolderSmartDraftDirty] = useState(false)
  const hasUnsavedDraft =
    folderSmartDraftDirty ||
    Boolean(folderChildren?.rows.length) ||
    agent.override !== modalData.recovery?.agent ||
    agent.surface !== modalData.recovery?.surface ||
    hasComposerModalUnsavedDraft(cardProps, modalData, agent.draft)
  const handleManageProjects = useManageProjectsSettingsAction(hasUnsavedDraft)
  const handleManageHosts = useManageHostsSettingsAction(hasUnsavedDraft)

  return (
    <>
      <DialogHeader className="gap-1">
        <div className="flex min-w-0 items-center justify-between gap-3 pe-7">
          <DialogTitle className="text-base font-semibold">
            {folderWorkspaceEntry || isFolderWorkspaceTarget
              ? t(
                  'auto.components.sidebar.FolderWorkspaceComposerDialog.title',
                  'Create Folder Workspace'
                )
              : primaryActionLabel}
          </DialogTitle>
          <FolderSmartComposerControl
            composer={composer}
            onDraftDirtyChange={setFolderSmartDraftDirty}
          />
        </div>
        <DialogDescription className="sr-only">
          {t(
            'components.newWorkspace.createDescription',
            'Choose the project and workspace name. Select an agent if you want to start one.'
          )}
        </DialogDescription>
      </DialogHeader>
      <NewWorkspaceComposerCard
        contextualTourSource={modalData.contextualTourSource}
        // Keep focus rings inside the scroll padding while aligning content edges to the dialog's 24px inset.
        contentClassName="-mx-2 flex-1 overflow-y-auto px-2 pb-1 scrollbar-sleek"
        composerRef={composerRef}
        onComposerNodeChange={onComposerNodeChange}
        nameInputRef={nameInputRef}
        quickAgent={agent.agent}
        quickAgentIsUnselected={agent.unselected}
        agentPickerDraft={agent.draft}
        agentSetupDisabled={
          agent.model.state !== 'settled' || agent.model.pickerContext?.executionHostId !== 'local'
        }
        onQuickAgentChange={agent.onPick}
        {...cardProps}
        {...agent.agentPreferences}
        folderWorkspaceEntry={folderWorkspaceEntry}
        folderChildren={folderChildren}
        onProjectChange={preserveTargetOnChange(cardProps.onProjectChange)}
        onRepoChange={preserveTargetOnChange(cardProps.onRepoChange)}
        onProjectHostSetupChange={preserveTargetOnChange(cardProps.onProjectHostSetupChange)}
        onEphemeralVmRecipeChange={preserveTargetOnChange(cardProps.onEphemeralVmRecipeChange)}
        // Chips list offered agents, keeping a pick whose chat is still being learned.
        detectedAgentIds={agent.chipAgentIds}
        createDisabled={createDisabled}
        agentSurfaceRows={
          cardProps.agentRows
            ? {
                model: agent.model,
                selection: agent.selection,
                surface: agent.surface,
                contextKey: agent.contextKey,
                onPick: agent.onPick
              }
            : undefined
        }
        primaryActionLabel={primaryActionLabel}
        onOpenAgentSettings={(invoker) => {
          agentSettingsInvoker.current = invoker
          setAgentSettingsOpen(true)
        }}
        onCreate={() => void handleCreate()}
        onAddProjectOverride={handleOpenAddProject}
        onAddProjectEntryRequest={handleOpenAddProjectEntryRequest}
        onNestedDialogOpenChange={handleNestedDialogOpenChange}
        onManageProjects={handleManageProjects}
        onManageHosts={handleManageHosts}
      />
      {agentSettingsMounted ? (
        <Suspense fallback={null}>
          <AgentSettingsDialog
            open={agentSettingsOpen}
            hostTarget={agent.settingsTarget()}
            onOpenChange={setAgentSettingsOpen}
            onCloseAutoFocus={(event) => {
              const invoker = agentSettingsInvoker.current
              agentSettingsInvoker.current = null
              restoreAgentSettingsInvoker(event, invoker)
            }}
          />
        </Suspense>
      ) : null}
      {addProjectMounted ? (
        <Suspense fallback={null}>
          <HostedAddRepoDialog hosted={addProjectController} />
        </Suspense>
      ) : null}
    </>
  )
}
