import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { FolderSmartComposerControl } from '../folder-smart/FolderSmartComposerControl'
import { useComposerSubmitShortcut } from './use-composer-submit-shortcut'
import { useCreateAfterEmojiShortcodes } from './use-create-after-emoji-shortcodes'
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
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NewWorkspaceComposerDialog } from './NewWorkspaceComposerDialog'
import NewWorkspaceComposerCard from '@/components/new-workspace/composer/NewWorkspaceComposerCard'
import { restoreAgentSettingsInvoker } from '@/components/agent/restore-agent-settings-invoker'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { useComposerHostedAddProject } from '../project-selection/use-composer-hosted-add-project'
import { useComposerState } from '@/hooks/useComposerState'
import { useTranslate } from '@/i18n/use-translate'
import { getFolderWorkspacePrimaryActionLabel } from '@/components/sidebar/workspace-creation/folder/folder-workspace-source-selection'
import {
  composerAgentSetupAvailable,
  composerFolderTarget
} from '@/lib/workspace/creation/quick-workspace-agent-selection'
import { useWorkspaceComposerAgent } from './use-workspace-composer-agent'

export default function NewWorkspaceComposerModal({
  opener
}: {
  opener?: HTMLElement | null
}): React.JSX.Element | null {
  const visible = useAppStoreKey('activeModal', (s) => s === 'new-workspace-composer')
  const modalData: ComposerModalData | undefined = useAppStoreKey('modalData')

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

  return (
    <ComposerModalBody
      modalData={modalData ?? {}}
      opener={opener}
      onClose={appStoreActions.closeModal}
    />
  )
}

function ComposerModalBody({
  modalData,
  opener,
  onClose
}: {
  modalData: ComposerModalData
  opener: HTMLElement | null | undefined
  onClose: () => void
}): React.JSX.Element {
  const submitCancelledRef = useRef(false)
  const handleDismiss = useCallback(() => {
    submitCancelledRef.current = true
    onClose()
  }, [onClose])
  const isSubmissionCancelled = useCallback(() => submitCancelledRef.current, [])

  return (
    <NewWorkspaceComposerDialog
      opener={opener}
      onDismiss={handleDismiss}
      wasDismissed={isSubmissionCancelled}
    >
      <QuickTabBody
        modalData={modalData}
        onClose={onClose}
        isSubmissionCancelled={isSubmissionCancelled}
      />
    </NewWorkspaceComposerDialog>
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
    initialBaseBranchStartPoint: modalData.initialBaseBranchStartPoint,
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
    parentBranchPrefill,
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

  const createNow = useCallback(async (): Promise<void> => {
    // A preset edit can start while Create waits for emoji shortcodes.
    if (
      createDisabled ||
      checkingAgentSettings.current ||
      composerRef.current?.hasAttribute('data-sparse-preset-editing')
    ) {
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
              parentBranchPrefill,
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
    composerRef,
    createDisabled,
    folderChildren?.parent,
    onClose,
    agent,
    isSubmissionCancelled,
    submitQuick,
    modalData,
    cardProps,
    parentBranchPrefill
  ])
  const { createBlocked, handleCreate, pendingEmojiShortcodes } = useCreateAfterEmojiShortcodes(
    cardProps,
    createDisabled,
    createNow,
    modalData.prefilledNameShortcodes
  )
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
  useComposerSubmitShortcut({ composerRef, createBlocked, handleCreate, nestedDialogOpen })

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
          agent.model.state !== 'settled' ||
          !composerAgentSetupAvailable({
            executionHostId: agent.model.pickerContext?.executionHostId,
            hostCapabilities: agent.hostCapabilities,
            folderTarget: composerFolderTarget(isFolderWorkspaceTarget, agent.workspaceKind),
            hostOnline: agent.hostOnline
          })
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
        pendingEmojiShortcodes={pendingEmojiShortcodes}
        projectLocked={modalData.lockProject === true}
        // Chips list offered agents, keeping a pick whose chat is still being learned.
        detectedAgentIds={agent.chipAgentIds}
        createDisabled={createBlocked}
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
        onCreate={handleCreate}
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
