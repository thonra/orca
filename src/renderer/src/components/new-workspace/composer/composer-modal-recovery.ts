import type { ComposerModalData } from './composer-modal-data'
import { reopenedBaseBranch } from './reopened-base-branch'
import type { ParentBranchPrefill } from '@/hooks/composer-state/workspace-start-point/parent-branch-start-point'
import type { UseComposerStateResult } from '@/hooks/useComposerState'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { toast } from 'sonner'
import {
  formatWorkspaceCreateError,
  getWorkspaceCreateErrorToastMessage
} from '@/lib/workspace/creation/workspace-create-error-format'

export function offerComposerModalRecovery(
  error: unknown,
  modalData: ComposerModalData,
  cardProps: UseComposerStateResult['cardProps'],
  parentBranchPrefill: ParentBranchPrefill | undefined,
  quickAgentPick: Omit<NonNullable<ComposerModalData['recovery']>, 'note'>,
  quickAgentOverride: TuiAgent | null | undefined,
  isSubmissionCancelled: () => boolean
): void {
  if (isSubmissionCancelled()) {
    return
  }
  const snapshot = {
    ...modalData,
    prefilledName: cardProps.name,
    initialRepoId: cardProps.repoId,
    ...reopenedBaseBranch(modalData, parentBranchPrefill, cardProps),
    initialWorkspaceTarget:
      cardProps.selectedProjectId && cardProps.selectedRepoExecutionHostId
        ? {
            projectId: cardProps.selectedProjectId,
            hostId: cardProps.selectedRepoExecutionHostId,
            projectHostSetupId: cardProps.selectedProjectHostSetupId ?? null
          }
        : modalData.initialWorkspaceTarget,
    linkedWorkItem: cardProps.linkedWorkItem,
    recovery: { ...quickAgentPick, agent: quickAgentOverride, note: cardProps.note }
  }
  toast.error(getWorkspaceCreateErrorToastMessage(formatWorkspaceCreateError(error)), {
    action: {
      label: translate('auto.lib.composerCreateHandoff.reopen', 'Reopen'),
      onClick: () => {
        if (!isSubmissionCancelled() && useAppStore.getState().activeModal === 'none') {
          useAppStore.getState().openModal('new-workspace-composer', snapshot)
        }
      }
    }
  })
}
