import { useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { changeBookmarkLibrary } from '@/components/bookmarks/bookmark-state'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { runtimeHostConnectionStateForEntry } from '@/runtime/hosts/connections/runtime-host-connection-state'
import { captureRuntimeEnvironmentRequestRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { useRuntimeHostStatusSelector } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStore } from '@/store'
import type { ProjectGroupCreateOptions } from '@/store/project-groups/project-group-mutations'
import {
  parseExecutionHostId,
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { PROJECT_GROUP_CREATE_ID_RUNTIME_CAPABILITY } from '../../../../../shared/project/groups/project-group-order-capability'
import { lastVerifiedRuntimeStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { resolveVisibleWorkspaceHostIds } from '../../../../../shared/workspace-view/workspace-host-visibility'
import type { BookmarkPage } from '../../../../../shared/project/bookmarks/bookmark-contract'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import { ProjectGroupNameDialog } from '../worktree-list/rows/ProjectGroupNameDialog'
import { ProjectGroupDraftConversation } from './ProjectGroupDraftConversation'

type GroupInfoDraft = { description: string; links: BookmarkPage[] }

export function NewProjectGroupDialog({
  hostId,
  onOpenChange
}: {
  hostId: ExecutionHostId
  onOpenChange: (open: boolean) => void
}) {
  const t = useTranslate()
  const descriptionId = useId()
  const host = parseExecutionHostId(hostId)
  const environmentId = host?.kind === 'runtime' ? host.environmentId : undefined
  const connection = useRuntimeHostStatusSelector(environmentId, runtimeHostConnectionStateForEntry)
  const remoteStatus = useRuntimeHostStatusSelector(environmentId, lastVerifiedRuntimeStatus)
  const draftEnabled =
    !isWebClientLocation() &&
    Boolean(window.api?.projectGroups?.generateDraft && window.api.bookmarks)
  const draftUnavailable = environmentId
    ? connection !== 'connected' && connection !== 'workspace-window-closed'
      ? t('projectGroupDraft.hostOffline', 'Connect to the selected host to use Smart.')
      : !remoteStatus?.capabilities?.includes(PROJECT_GROUP_CREATE_ID_RUNTIME_CAPABILITY)
        ? t('projectGroupDraft.hostUnsupported', 'Update the selected host to use Smart.')
        : undefined
    : undefined
  const [info, setInfo] = useState<GroupInfoDraft | null>(null)
  const [groupCreated, setGroupCreated] = useState(false)
  const infoEdit = useRef(0)
  const created = useRef<ProjectGroup | null>(null)
  const createOptions = useRef<ProjectGroupCreateOptions | undefined>(undefined)
  const saving = useRef(false)

  const editInfo = (next: GroupInfoDraft | null): void => {
    infoEdit.current += 1
    setInfo(next)
  }

  const submit = async (name: string, directory: string | null): Promise<void> => {
    saving.current = true
    await runWithFinally(
      async () => {
        if (info && !createOptions.current) {
          if (draftUnavailable) {
            throw new Error(
              connection !== 'connected' && connection !== 'workspace-window-closed'
                ? 'project_group_draft_host_offline'
                : 'project_group_draft_host_unsupported'
            )
          }
          createOptions.current = {
            creationId: createNonSecureContextUuid(),
            ...(environmentId && remoteStatus
              ? {
                  expectedEnvironmentRuntimeId: remoteStatus.runtimeId,
                  expectedEnvironmentPairingRevision:
                    captureRuntimeEnvironmentRequestRevision(environmentId)
                }
              : {})
          }
        }
        let group = created.current
        if (!group) {
          group = await useAppStore
            .getState()
            .createProjectGroup(name, hostId, directory ?? undefined, {
              ...createOptions.current,
              throwOnError: true
            })
          if (!group) {
            throw new Error('project_group_save_unconfirmed')
          }
          created.current = group
          setGroupCreated(true)
          showCreatedGroup(group)
        }
        if (info) {
          try {
            await changeBookmarkLibrary({
              type: 'initializeGroupInfo',
              scope: { kind: 'group', id: group.id },
              ...info
            })
          } catch {
            throw new Error('project_group_info_save_failed')
          }
        }
      },
      () => {
        saving.current = false
      }
    )
  }

  return (
    <ProjectGroupNameDialog
      open
      title={t('auto.components.sidebar.ProjectGroupNameDialog.newGroupTitle', 'New Group')}
      initialName=""
      workingDirectory={{ initialPath: '', hostId }}
      groupCreated={groupCreated}
      confirmLabel={
        groupCreated
          ? t('projectGroupDraft.retrySave', 'Retry saving Group Info')
          : t('auto.components.sidebar.ProjectGroupNameDialog.create', 'Create')
      }
      onOpenChange={onOpenChange}
      onSubmit={submit}
      renderDraftFields={
        draftEnabled
          ? ({ name, captureSuggestedName, submitting, render }) => (
              <ProjectGroupDraftConversation
                hostId={hostId}
                disabled={submitting || groupCreated}
                unavailableReason={draftUnavailable}
                captureDraft={() => {
                  const applyName = captureSuggestedName()
                  const edit = infoEdit.current
                  return {
                    currentDraft: {
                      name: name.slice(0, 100),
                      description: info?.description ?? ''
                    },
                    apply: (draft, links) => {
                      if (saving.current) {
                        return
                      }
                      applyName(draft.name)
                      if (infoEdit.current === edit) {
                        const existing = info?.links ?? []
                        const existingUrls = new Set(existing.map((link) => link.url))
                        setInfo({
                          description: draft.description,
                          links: [
                            ...existing,
                            ...links.filter((link) => !existingUrls.has(link.url))
                          ]
                        })
                      }
                    }
                  }
                }}
                render={({ trigger, pane, dismiss }) =>
                  render({
                    pane,
                    dismiss,
                    fields: (
                      <div className="space-y-3">
                        {groupCreated ? null : trigger}
                        {info ? (
                          <div className="space-y-2 rounded-md border p-3">
                            <div className="flex items-center justify-between gap-2">
                              <Label htmlFor={descriptionId}>
                                {environmentId
                                  ? t(
                                      'projectGroupDraft.profile',
                                      'Group Info description · This profile'
                                    )
                                  : t('projectGroupDraft.description', 'Group Info description')}
                              </Label>
                              {!groupCreated ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={submitting}
                                  onClick={() => editInfo(null)}
                                >
                                  {t('projectGroupDraft.remove', 'Remove draft')}
                                </Button>
                              ) : null}
                            </div>
                            <Textarea
                              id={descriptionId}
                              rows={3}
                              maxLength={800}
                              disabled={submitting || groupCreated}
                              value={info.description}
                              onChange={(event) =>
                                editInfo({ ...info, description: event.target.value })
                              }
                            />
                            {info.links.length ? (
                              <ul
                                className="max-h-24 overflow-y-auto scrollbar-sleek"
                                aria-label={t('projectGroupDraft.links', 'Links from the source')}
                              >
                                {info.links.map((link) => (
                                  <li
                                    key={link.url}
                                    className="flex items-center justify-between gap-2"
                                  >
                                    <span className="min-w-0 wrap-anywhere text-xs">
                                      {link.url}
                                    </span>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={t(
                                        'projectGroupDraft.removeLink',
                                        'Remove {{title}}',
                                        {
                                          title: link.title
                                        }
                                      )}
                                      disabled={submitting || groupCreated}
                                      onClick={() =>
                                        editInfo({
                                          ...info,
                                          links: info.links.filter(
                                            (entry) => entry.url !== link.url
                                          )
                                        })
                                      }
                                    >
                                      <X className="size-3.5" />
                                    </Button>
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    )
                  })
                }
              />
            )
          : undefined
      }
    />
  )
}

function showCreatedGroup(group: ProjectGroup): void {
  const state = useAppStore.getState()
  const shown = resolveVisibleWorkspaceHostIds(
    state.visibleWorkspaceHostIds,
    state.workspaceHostScope
  )
  const groupHost = getRepoExecutionHostId(group)
  if (shown && !shown.includes(groupHost)) {
    state.setVisibleWorkspaceHostIds([...shown, groupHost])
  }
  if (state.groupBy !== 'repo') {
    state.setGroupBy('repo')
  }
  if (state.sidebarBody === 'agents') {
    state.setSidebarBody('workspaces')
  }
}
