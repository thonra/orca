import { Suspense, useRef, useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { BotProjectGroupPicker } from './BotProjectGroupPicker'
import {
  projectGroupRef,
  type BotProjectGroupRef
} from '../../../../shared/bots/bot-project-groups'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

const LazyProjectGroupNameDialog = lazyWithRetry(
  () =>
    import('../sidebar/worktree-list/rows/ProjectGroupNameDialog').then((module) => ({
      default: module.ProjectGroupNameDialog
    })),
  { reloadKey: 'bot-project-group-name-dialog' }
)

export function BotProjectGroupField({
  group,
  fieldLabel,
  ungroupedLabel,
  onChange,
  hostId,
  disabled,
  canCreate = true
}: {
  group: BotProjectGroupRef | 'unavailable' | null
  fieldLabel?: string
  ungroupedLabel?: string
  onChange: (group: BotProjectGroupRef | null) => void
  hostId: ExecutionHostId
  disabled?: boolean
  canCreate?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [creatingOn, setCreatingOn] = useState<ExecutionHostId | null>(null)
  return (
    <>
      <BotProjectGroupPicker
        value={group ?? 'default'}
        fieldLabel={fieldLabel}
        ungroupedLabel={ungroupedLabel}
        onChange={(value) => onChange(typeof value === 'object' ? value : null)}
        disabled={disabled}
        triggerRef={triggerRef}
        onCreate={canCreate ? () => setCreatingOn(hostId) : undefined}
      />
      {creatingOn ? (
        <Suspense fallback={null}>
          <LazyProjectGroupNameDialog
            open
            title={t('auto.components.sidebar.ProjectGroupNameDialog.newGroupTitle', 'New Group')}
            description={t(
              'auto.components.sidebar.ProjectGroupNameDialog.newGroupDescription',
              'You can add projects after creating the group.'
            )}
            initialName=""
            workingDirectory={{ initialPath: '', hostId: creatingOn }}
            confirmLabel={t('auto.components.sidebar.ProjectGroupNameDialog.create', 'Create')}
            returnFocusRef={triggerRef}
            onOpenChange={(open) => {
              if (!open) {
                setCreatingOn(null)
              }
            }}
            onSubmit={async (name, directory) => {
              const created = await useAppStore
                .getState()
                .createProjectGroup(name, creatingOn, directory ?? undefined, {
                  throwOnError: true
                })
              if (!created) {
                throw new Error('project_group_save_unconfirmed')
              }
              onChange(projectGroupRef(created))
            }}
          />
        </Suspense>
      ) : null}
    </>
  )
}
