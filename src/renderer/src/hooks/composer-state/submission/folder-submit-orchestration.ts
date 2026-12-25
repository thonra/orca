import {
  createComposerFolderParent,
  folderCreateDefinitelyRefused
} from '../folder-children/folder-composer-parent'
import { getProjectGroupDefaultWorkingDirectory } from '../../../../../shared/project/groups/project-groups'
import { projectGroupHookOwner } from '../../../../../shared/workspace-setup/hooks/workspace-hook-owner'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { PROJECT_GROUP_FOLDER_SETUP_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { resolveFolderSetupSupported } from '@/lib/workspace/creation/setup/folder-setup-support'
import { checkRuntimeGroupHooks } from '@/runtime/repo-hooks/runtime-hooks-client'
import { deriveWorkspaceSetupState } from '@/lib/workspace/creation/setup/workspace-setup-preparation'
import { getSetupConfig } from '../../../../../shared/workspace-setup/hooks/orca-hook-setup-config'
import { useAppStore } from '@/store/index'
import type { QuickSubmitOptions } from './quick-creation-request'

import { useCallback, useRef } from 'react'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { settleComposerSubmit } from '@/lib/workspace/creation/composer-submit-cancellation'
import { isTuiAgentEnabled } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import { loadChunkWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { translate } from '@/i18n/i18n'
import {
  formatWorkspaceCreateError,
  getWorkspaceCreateErrorToastMessage
} from '@/lib/workspace/creation/workspace-create-error-format'
import { toast } from 'sonner'
import type { FolderSubmitOrchestrationInput } from './folder-submit-orchestration-input'
import { canResolveFolderSmartGitHubSubmit } from '../composer-decisions'

// Setup trust and the folder create pipeline load on submit; a failed load reports like any create error.
const loadWorkspaceSetupTrust = () =>
  loadChunkWithRetry(() => import('@/lib/workspace/creation/setup/workspace-setup-trust'), {
    reloadKey: 'workspace-setup-trust',
    canRecover: () => false
  })
const loadFolderWorkspaceComposerSubmit = () =>
  loadChunkWithRetry(
    () => import('@/components/sidebar/workspace-creation/folder/folder-workspace-composer-submit'),
    { reloadKey: 'folder-workspace-composer-submit', canRecover: () => false }
  )

export function useFolderSubmitOrchestration(input: FolderSubmitOrchestrationInput) {
  const {
    folderChildren,
    groupSetup,
    revealSetupChoice,
    clearNewWorkspaceDraft,
    createFolderWorkspace,
    disabledTuiAgents,
    folderCreateDisabled,
    folderSourceRepos,
    folderTargetIsRemote,
    folderTargetRuntimeEnvironmentId,
    isSubmissionCancelled,
    lastAutoNameRef,
    linkedWorkItem,
    name,
    note,
    onCreated,
    persistDraft,
    resolvePendingSmartGitHubSubmit,
    selectedProjectGroup,
    setCreateError,
    setCreating,
    settings,
    taskSourceContext,
    telemetrySource
  } = input
  const submitting = useRef(false)
  const batchParentSent = useRef(false)

  const submitFolderTarget = useCallback(
    async (requestedAgent: TuiAgent | null, options?: QuickSubmitOptions): Promise<void> => {
      if (
        !selectedProjectGroup ||
        !getProjectGroupDefaultWorkingDirectory(selectedProjectGroup) ||
        folderCreateDisabled ||
        !folderChildren.canSubmit ||
        submitting.current ||
        batchParentSent.current
      ) {
        return
      }
      const plan = folderChildren.rows
      const useBatch = plan.length > 0
      const batchTarget = folderChildren.target
      const pairingRevision = folderTargetRuntimeEnvironmentId
        ? captureRuntimeEnvironmentRequestRevision(folderTargetRuntimeEnvironmentId)
        : undefined
      submitting.current = true
      setCreateError(null)
      setCreating(true)
      try {
        const shouldResolveSmartGitHubSubmit = canResolveFolderSmartGitHubSubmit({
          hasFolderSourceRepos: folderSourceRepos.length > 0
        })
        const smartGitHubSettlement = await settleComposerSubmit(
          shouldResolveSmartGitHubSubmit
            ? resolvePendingSmartGitHubSubmit()
            : Promise.resolve({ kind: 'none' } as const),
          isSubmissionCancelled
        )
        if (smartGitHubSettlement.status === 'cancelled') {
          return
        }
        const smartGitHubResolution = smartGitHubSettlement.value
        const smartGitHubMetadata =
          smartGitHubResolution.kind === 'none' ? null : smartGitHubResolution
        const submitLinkedWorkItem = smartGitHubMetadata?.linkedWorkItem ?? linkedWorkItem
        const agent =
          requestedAgent && isTuiAgentEnabled(requestedAgent, disabledTuiAgents)
            ? requestedAgent
            : null
        if (isSubmissionCancelled()) {
          return
        }
        const owner = projectGroupHookOwner(selectedProjectGroup)
        if (owner) {
          const policySettlement = await settleComposerSubmit(
            groupSetup.waitForStartupPolicySave(),
            isSubmissionCancelled
          )
          if (policySettlement.status === 'cancelled' || !policySettlement.value) {
            return
          }
        }
        const setupSupported = await resolveFolderSetupSupported(
          owner,
          PROJECT_GROUP_FOLDER_SETUP_RUNTIME_CAPABILITY
        )
        let setupApproval = {}
        if (owner && setupSupported) {
          const inspected = await checkRuntimeGroupHooks(
            getRepoExecutionHostId(selectedProjectGroup),
            selectedProjectGroup.id
          )
          if (isSubmissionCancelled()) {
            return
          }
          groupSetup.commitHooks(inspected)
          const inspectedGroup = { ...selectedProjectGroup, hookSettings: inspected.hookSettings }
          const setup = deriveWorkspaceSetupState(
            inspectedGroup,
            getSetupConfig({ ...owner, hookSettings: inspected.hookSettings }, inspected.hooks),
            groupSetup.decision
          )
          if (setup.requiresExplicitSetupChoice && !groupSetup.decision) {
            revealSetupChoice()
            return
          }
          const { confirmWorkspaceSetupDecision } = await loadWorkspaceSetupTrust()
          const confirmed = await confirmWorkspaceSetupDecision(
            useAppStore.getState,
            owner.id,
            setup.resolvedSetupDecision ?? 'inherit',
            getRepoExecutionHostId(selectedProjectGroup),
            isSubmissionCancelled,
            undefined,
            undefined,
            'workspace',
            inspected.hooks ?? null
          )
          if (confirmed === 'cancelled') {
            return
          }
          setupApproval = confirmed
        }
        const { submitFolderWorkspaceCreate } = await loadFolderWorkspaceComposerSubmit()
        if (isSubmissionCancelled()) {
          return
        }
        const result = await submitFolderWorkspaceCreate({
          keepOpen: useBatch,
          projectGroup: selectedProjectGroup,
          setupSupported,
          setupApproval,
          isCancelled: isSubmissionCancelled,
          name: smartGitHubMetadata?.workspaceName ?? name,
          lastAutoName: lastAutoNameRef.current,
          linkedWorkItem: submitLinkedWorkItem,
          linkedTaskSourceContext:
            smartGitHubResolution.kind === 'metadata-only'
              ? smartGitHubResolution.sourceContext
              : taskSourceContext,
          note,
          quickAgent: agent,
          launchChoice: options?.launchChoice,
          launchInputs: options?.launchInputs,
          legacyLaunchInputs: options?.legacyLaunchInputs,
          autoRenameBranchFromWork: settings?.autoRenameBranchFromWork,
          settings: settings ?? undefined,
          agentCmdOverrides: settings?.agentCmdOverrides,
          terminalWindowsShell: settings?.terminalWindowsShell,
          isRemote: folderTargetIsRemote,
          launchSource: telemetrySource === 'onboarding' ? 'onboarding' : 'new_workspace_composer',
          runtimeEnvironmentId: folderTargetRuntimeEnvironmentId,
          createFolderWorkspace: (input) => {
            batchParentSent.current = useBatch
            return createComposerFolderParent(
              createFolderWorkspace,
              input,
              selectedProjectGroup,
              folderTargetRuntimeEnvironmentId,
              pairingRevision
            )
          },
          onOpenChange: (open) => {
            if (!open) {
              if (persistDraft) {
                clearNewWorkspaceDraft()
              }
              onCreated?.()
            }
          }
        })
        if (useBatch && batchTarget) {
          const folder = result?.folderWorkspace
          if (!folder) {
            folderChildren.setParentUncertain(true)
            return
          }
          await folderChildren.run(
            { ...batchTarget, folderWorkspaceId: folder.id, pairingRevision },
            plan
          )
        }
        if (!result) {
          setCreateError({
            title: translate(
              'auto.hooks.useComposerState.folderWorkspaceCreateFailedTitle',
              'Folder workspace creation failed'
            ),
            message: translate(
              'auto.hooks.useComposerState.folderWorkspaceCreateFailedMessage',
              'The folder workspace could not be created. Check the error details above, then try again.'
            )
          })
        }
      } catch (error) {
        if (batchParentSent.current && !folderChildren.parent) {
          if (folderCreateDefinitelyRefused(error)) {
            batchParentSent.current = false
          } else {
            folderChildren.setParentUncertain(true)
          }
        }
        if (isSubmissionCancelled()) {
          return
        }
        const formattedError = formatWorkspaceCreateError(error)
        setCreateError(formattedError)
        toast.error(getWorkspaceCreateErrorToastMessage(formattedError))
      } finally {
        submitting.current = false
        setCreating(false)
      }
    },
    [
      folderChildren,
      groupSetup,
      revealSetupChoice,
      clearNewWorkspaceDraft,
      createFolderWorkspace,
      disabledTuiAgents,
      folderCreateDisabled,
      folderTargetIsRemote,
      folderTargetRuntimeEnvironmentId,
      folderSourceRepos.length,
      isSubmissionCancelled,
      linkedWorkItem,
      name,
      note,
      onCreated,
      persistDraft,
      resolvePendingSmartGitHubSubmit,
      selectedProjectGroup,
      settings,
      taskSourceContext,
      telemetrySource,
      lastAutoNameRef,
      setCreateError,
      setCreating
    ]
  )

  return {
    submitFolderTarget
  }
}
