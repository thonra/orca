import { useLayoutEffect, useRef, type RefObject } from 'react'
import {
  useFolderChildren,
  type FolderChildrenController
} from './composer-state/folder-children/use-folder-children'
import {
  sameFolderComposerTarget,
  type FolderComposerSuggestions
} from './composer-state/folder-children/folder-child-draft'
import type { LinkedWorkItemSummary } from '@/lib/workspace/creation/new-workspace'
import type { GitHubWorkItem } from '../../../shared/github/work-items/work-item-types'
import type { TuiAgent } from '../../../shared/agent-launch/catalog/tui-agent'
import type { QuickSubmitOptions } from './composer-state/submission/quick-creation-request'
import type { TaskSourceContext } from '../../../shared/work-items/task-source-context'
import type { WorkspaceSource as WorkspaceCreateTelemetrySource } from '../../../shared/workspace/creation/workspace-source'
import type { WorkspaceStatus } from '../../../shared/worktree/types'
import type { WorkspaceCreationTargetHint } from '@/lib/workspace/creation/project-host-workspace-target'
import type { ComposerModalData } from '@/components/new-workspace/composer/composer-modal-data'
import { buildComposerCardProps } from './composer-state/card-projection/composer-card-props'
import {
  canResolveFolderSmartGitHubSubmit,
  getInitialAutoManagedWorkspaceName,
  getInitialGitHubPrStartPointSelection,
  getMatchingLinkedTaskSourceContext,
  isExplicitWorkspaceNameInput,
  resolveInitialWorkspaceRunSeed,
  resolveSmartGitHubCreateNames,
  retargetGitHubPrStartPointSelection,
  type ComposerDecisions
} from './composer-state/composer-decisions'
import { useComposerTargetState } from './composer-state/composer-target-state'
import { useComposerExternalSync } from './composer-state/composer-external-sync'
import { useComposerSourceState } from './composer-state/composer-source-state'
import { useComposerSubmitOrchestration } from './composer-state/composer-submit-orchestration'
import { assembleComposerModel } from './composer-state/assemble-composer-model'
import type {
  ComposerCardActionProps,
  ComposerCardSourceProps
} from './composer-state/card-projection/composer-card-contract'

export type UseComposerStateOptions = {
  initialRepoId?: string
  initialProjectGroupScope?: ComposerModalData['initialProjectGroupScope']
  initialEphemeralVmRecipeId?: string
  initialProjectGroupId?: string
  initialProjectGroupHostId?: ComposerModalData['initialProjectGroupHostId']
  initialName?: string
  initialPrompt?: string
  initialNote?: string
  initialLinkedWorkItem?: LinkedWorkItemSummary | null
  initialGitHubWorkItem?: GitHubWorkItem | null
  initialTaskSourceContext?: TaskSourceContext | null
  initialWorkspaceTarget?: WorkspaceCreationTargetHint | null
  initialWorkspaceStatus?: WorkspaceStatus
  initialBaseBranch?: string
  initialParentWorktreeId?: string
  persistDraft: boolean
  onCreated?: () => void
  isSubmissionCancelled?: () => boolean
  repoIdOverride?: string
  onRepoIdOverrideChange?: (value: string) => void
  telemetrySource?: WorkspaceCreateTelemetrySource
  enableIssueAutomation?: boolean
}

export type ComposerCardProps = ComposerCardSourceProps & ComposerCardActionProps

export type UseComposerStateResult = {
  folderSuggestions?: FolderComposerSuggestions
  folderChildren?: FolderChildrenController
  cardProps: ComposerCardProps
  composerRef: RefObject<HTMLDivElement | null>
  onComposerNodeChange: (node: HTMLDivElement | null) => void
  promptTextareaRef: RefObject<HTMLTextAreaElement | null>
  nameInputRef: RefObject<HTMLInputElement | null>
  submitQuick: (agent: TuiAgent | null, options?: QuickSubmitOptions) => Promise<void>
  createDisabled: boolean
  selectAddedProjectGroup: (groupId: string) => boolean
  selectAddedProjectRepo: (repoId: string) => void
}

const COMPOSER_DECISIONS: ComposerDecisions = {
  canResolveFolderSmartGitHubSubmit,
  getInitialAutoManagedWorkspaceName,
  getInitialGitHubPrStartPointSelection,
  getMatchingLinkedTaskSourceContext,
  isExplicitWorkspaceNameInput,
  resolveInitialWorkspaceRunSeed,
  resolveSmartGitHubCreateNames,
  retargetGitHubPrStartPointSelection
}

export function useComposerState(options: UseComposerStateOptions): UseComposerStateResult {
  const target = useComposerTargetState(options, COMPOSER_DECISIONS)
  const external = useComposerExternalSync(target)
  const source = useComposerSourceState(target, external)
  const folderChildren = useFolderChildren({
    group: options.initialProjectGroupId ? target.initialTargetState.selectedProjectGroup : null,
    repos: target.composerTargetStore.eligibleRepos,
    includeHiddenProject: target.runtimeTargetSelection.includeHiddenProject,
    isCancelled: target.composerTargetStore.isSubmissionCancelled
  })
  const submit = useComposerSubmitOrchestration(
    target,
    external,
    source,
    folderChildren,
    options.initialProjectGroupScope
  )
  const model = assembleComposerModel(target, external, source, submit)
  const builtCard = buildComposerCardProps(model)
  const nameEdited = useRef(false)
  const suggestedName = useRef<string | undefined>(undefined)
  const suggestions = model.creating ? undefined : folderChildren.suggestions()
  const latestSuggestions = useRef(suggestions)
  const { name, handleNameValueChange } = model
  useLayoutEffect(() => {
    latestSuggestions.current = suggestions && {
      ...suggestions,
      apply: (target, patch) => {
        if (!sameFolderComposerTarget(suggestions.target, target)) {
          return
        }
        const nextName = patch.name?.trim()
        if (nextName && !nameEdited.current && (!name.trim() || name === suggestedName.current)) {
          suggestedName.current = nextName
          handleNameValueChange(nextName)
        }
        suggestions.apply(target, patch)
      }
    }
    return () => {
      latestSuggestions.current = undefined
    }
  }, [handleNameValueChange, name, suggestions])
  const cardProps: ComposerCardProps = {
    ...builtCard.cardProps,
    onNameValueChange: (name) => {
      nameEdited.current = true
      return builtCard.cardProps.onNameValueChange(name)
    }
  }
  return {
    folderSuggestions: suggestions && {
      ...suggestions,
      apply: (target, patch) => latestSuggestions.current?.apply(target, patch)
    },
    folderChildren: options.initialProjectGroupId ? folderChildren : undefined,
    cardProps,
    composerRef: model.composerRef,
    onComposerNodeChange: model.handleComposerNodeChange,
    promptTextareaRef: model.promptTextareaRef,
    nameInputRef: model.nameInputRef,
    submitQuick: model.submitQuick,
    createDisabled: builtCard.createDisabled || !folderChildren.canSubmit,
    selectAddedProjectRepo: model.selectAddedProjectRepo,
    selectAddedProjectGroup: model.selectAddedProjectGroup
  }
}
