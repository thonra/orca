import { useAppStoreKey } from '@/store/use-app-store-keys'
import type React from 'react'
import { Suspense, useState } from 'react'
import { FolderTree } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { resolveVisibleWorkspaceHostIds } from '../../../../../shared/workspace-view/workspace-host-visibility'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'

const LazyNewProjectGroupDialog = lazyWithRetry(
  () =>
    import('./NewProjectGroupDialog').then((module) => ({
      default: module.NewProjectGroupDialog
    })),
  { reloadKey: 'new-project-group-name-dialog' }
)

export function NewProjectGroupButton(): React.JSX.Element {
  const t = useTranslate()
  const [hostId, setHostId] = useState<ExecutionHostId | null>(null)
  const isWebClient = isWebClientLocation()
  const pairedEnvironmentId = useAppStoreKey('runtimeEnvironments', (value) =>
    isWebClient ? value[0]?.id : undefined
  )
  const label = t('auto.components.sidebar.SidebarHeader.newGroup', 'New Group…')

  const openDialog = (): void => {
    if (isWebClient) {
      if (pairedEnvironmentId) {
        setHostId(toRuntimeExecutionHostId(pairedEnvironmentId))
      }
      return
    }
    const state = useAppStore.getState()
    const shown = resolveVisibleWorkspaceHostIds(
      state.visibleWorkspaceHostIds,
      state.workspaceHostScope
    )
    const scopedHost = shown?.length === 1 ? shown[0] : undefined
    setHostId(
      scopedHost && parseExecutionHostId(scopedHost)?.kind === 'runtime'
        ? scopedHost
        : LOCAL_EXECUTION_HOST_ID
    )
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            type="button"
            className="text-muted-foreground"
            aria-label={label}
            data-workspace-board-preserve-open=""
            disabled={isWebClient && !pairedEnvironmentId}
            onClick={openDialog}
          >
            <FolderTree className="size-3.5" strokeWidth={2.25} />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {label}
        </TooltipContent>
      </Tooltip>
      {hostId ? (
        <Suspense fallback={null}>
          <LazyNewProjectGroupDialog
            hostId={hostId}
            onOpenChange={(open) => {
              if (!open) {
                setHostId(null)
              }
            }}
          />
        </Suspense>
      ) : null}
    </>
  )
}
