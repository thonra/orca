import { useEffect, useId, useState } from 'react'
import { Check, GitBranch, LoaderCircle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { watchRuntimeRepoBaseRefDefault } from '@/runtime/source-control/references/runtime-repo-client'
import type {
  FolderChildDraft,
  FolderChildResult
} from '@/hooks/composer-state/folder-children/folder-child-draft'
import type { FolderChildrenController } from '@/hooks/composer-state/folder-children/use-folder-children'
import type { Repo } from '../../../../../shared/repository/repo-types'
import ProjectCombobox from '../project-selection/ProjectCombobox'
import { ProjectOptionDetail } from '../project-selection/ProjectComboboxRow'

function FolderChildRow({
  row,
  project,
  result,
  editable,
  removable,
  running,
  plan
}: {
  row: FolderChildDraft
  project: Repo | undefined
  result: FolderChildResult | undefined
  editable: boolean
  removable: boolean
  running: boolean
  plan: FolderChildrenController
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [detectedDefault, setDetectedDefault] = useState<string | null>(null)
  const configuredDefault = project?.worktreeBaseRef
  useEffect(() => {
    if (configuredDefault || !editable) {
      return
    }
    return watchRuntimeRepoBaseRefDefault(row.project.executionHostId, row.project.repoId, {
      onResult: (result) => setDetectedDefault(result.defaultBaseRef),
      onError: () => setDetectedDefault(null)
    })
  }, [configuredDefault, editable, row.project.executionHostId, row.project.repoId])
  const defaultBase = configuredDefault || detectedDefault
  const message = result && 'message' in result ? result.message : undefined
  const warning = result && 'warning' in result ? result.warning : undefined
  return (
    <li className="min-w-0 space-y-2 border-t border-border/70 pt-2">
      <div className="flex min-w-0 items-center gap-2">
        <GitBranch className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium">{row.projectName}</p>
          <ProjectOptionDetail
            detail={row.projectPath}
            className="text-2xs text-muted-foreground"
          />
        </div>
        {removable ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('workspace.folderChildren.remove', 'Remove {{name}}', {
              name: row.name || row.projectName
            })}
            onClick={() => plan.remove(row.id)}
          >
            <X className="size-3.5" />
          </Button>
        ) : null}
      </div>
      <div className="grid min-w-0 gap-2 min-[480px]:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <label htmlFor={`${id}-name`} className="block text-2xs text-muted-foreground">
            {t('workspace.folderChildren.name', 'Worktree name')}
          </label>
          <Input
            id={`${id}-name`}
            density="compact"
            disabled={!editable}
            value={row.name}
            onChange={(event) => plan.edit(row.id, { name: event.target.value })}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor={`${id}-base`} className="block text-2xs text-muted-foreground">
            {t('workspace.folderChildren.base', 'Base branch')}
          </label>
          <Input
            id={`${id}-base`}
            density="compact"
            disabled={!editable}
            value={row.baseBranch ?? ''}
            placeholder={
              defaultBase ?? t('workspace.folderChildren.defaultBase', 'Project default')
            }
            onChange={(event) => plan.edit(row.id, { baseBranch: event.target.value })}
          />
        </div>
      </div>
      {(editable && project?.hookSettings?.setupRunPolicy === 'ask') ||
      (result?.kind === 'failed' && result.needsSetupChoice) ? (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${id}-setup`} className="text-2xs text-muted-foreground">
            {t('workspace.folderChildren.setup', 'Setup')}
          </label>
          <select
            id={`${id}-setup`}
            className="h-7 rounded-md border border-input bg-background px-2 text-xs focus-visible:ring-2 focus-visible:ring-ring"
            value={row.setupDecision ?? ''}
            disabled={!editable}
            onChange={(event) =>
              plan.edit(row.id, {
                setupDecision:
                  event.target.value === 'run'
                    ? 'run'
                    : event.target.value === 'skip'
                      ? 'skip'
                      : undefined
              })
            }
          >
            <option value="">
              {t('workspace.folderChildren.chooseSetup', 'Choose how to run setup')}
            </option>
            <option value="run">{t('workspace.folderChildren.runSetup', 'Run setup')}</option>
            <option value="skip">{t('workspace.folderChildren.skipSetup', 'Skip setup')}</option>
          </select>
        </div>
      ) : null}
      {result ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div role="status" className="min-w-0 flex-1 space-y-1">
            {result.kind === 'creating' ? (
              <p className="flex items-center gap-1.5 text-muted-foreground">
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                {t('workspace.folderChildren.creating', 'Creating…')}
              </p>
            ) : null}
            {result.kind === 'created' ? (
              <p className="flex items-center gap-1.5">
                <Check className="size-3.5" aria-hidden />
                {t('workspace.folderChildren.created', 'Created')}
              </p>
            ) : null}
            {message ? <p className="break-words text-destructive">{message}</p> : null}
            {warning ? <p className="break-words text-muted-foreground">{warning}</p> : null}
          </div>
          {result.kind === 'failed' ||
          result.kind === 'unattached' ||
          result.kind === 'uncertain' ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={
                running ||
                (result.kind === 'failed' &&
                  (!row.name.trim() || (result.needsSetupChoice && !row.setupDecision)))
              }
              onClick={() => void plan.retry(row)}
            >
              {result.kind === 'failed'
                ? t('workspace.folderChildren.retry', 'Retry')
                : result.kind === 'unattached'
                  ? t('workspace.folderChildren.retryLink', 'Retry Folder link')
                  : t('workspace.folderChildren.recheck', 'Check again')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export function NewWorkspaceFolderChildren({
  plan,
  creating
}: {
  plan: FolderChildrenController
  creating: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label = useId()
  const running = creating || plan.running
  const canAdd = !running && !plan.parent && !plan.parentUncertain
  const projectOptions = plan.projects.map((repo) => ({
    kind: 'project' as const,
    id: repo.id,
    projectId: repo.id,
    repo,
    displayName: repo.displayName,
    badgeColor: repo.badgeColor,
    detail: repo.path
  }))
  return (
    <section
      aria-labelledby={label}
      className="min-w-0 space-y-2 rounded-md border border-border px-3 py-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={label} className="text-xs font-medium">
          {t('workspace.folderChildren.title', 'Child worktrees')}
        </h3>
        {canAdd && projectOptions.length ? (
          <ProjectCombobox
            options={projectOptions}
            value={null}
            onValueChange={plan.add}
            ariaLabel={t('workspace.folderChildren.add', 'Add child worktree')}
            placeholder={t('workspace.folderChildren.add', 'Add child worktree')}
            triggerClassName="h-7 min-w-0 w-auto px-2 text-xs"
          />
        ) : null}
      </div>
      {plan.parentUncertain ? (
        <p role="alert" className="text-xs text-destructive">
          {t(
            'workspace.folderChildren.unknownFolder',
            'Orca could not confirm Folder creation. Check your workspaces before creating another Folder.'
          )}
        </p>
      ) : null}
      {plan.parent ? (
        <p role="status" className="text-2xs text-muted-foreground">
          {t('workspace.folderChildren.folderCreated', 'Folder workspace created')}
        </p>
      ) : plan.support === 'ssh' ? (
        <p className="text-2xs text-muted-foreground">
          {t(
            'workspace.folderChildren.directSsh',
            'Child worktree creation is unavailable on direct SSH hosts.'
          )}
        </p>
      ) : plan.support === 'checking' ? (
        <p className="text-2xs text-muted-foreground">
          {t('workspace.folderChildren.checking', 'Checking the Folder host…')}
        </p>
      ) : plan.support === 'unavailable' ? (
        <p className="text-2xs text-muted-foreground">
          {t(
            'workspace.folderChildren.unavailable',
            'Child worktrees require a connected Folder host with support for batch creation.'
          )}
        </p>
      ) : (
        <p className="text-2xs text-muted-foreground">
          {projectOptions.length
            ? t('workspace.folderChildren.help', 'Optional. Add Git projects on the Folder’s host.')
            : t(
                'workspace.folderChildren.noProjects',
                'No eligible Git projects on the Folder’s host.'
              )}
        </p>
      )}
      {plan.rows.length ? (
        <p className="text-2xs text-muted-foreground">
          {t(
            'workspace.folderChildren.agentDefault',
            'The Agent choice applies to the Folder. Child worktrees use the host’s automatic Agent setting.'
          )}
        </p>
      ) : null}
      {plan.rows.length ? (
        <ul className="min-w-0 space-y-2">
          {plan.rows.map((row) => (
            <FolderChildRow
              key={row.id}
              row={row}
              project={plan.projects.find((project) => project.id === row.project.repoId)}
              result={plan.results[row.id] ?? (plan.parent ? { kind: 'waiting' } : undefined)}
              editable={canAdd || (!running && plan.results[row.id]?.kind === 'failed')}
              removable={canAdd}
              running={running}
              plan={plan}
            />
          ))}
        </ul>
      ) : null}
      {canAdd && plan.rows.length > 0 && !plan.canSubmit ? (
        <p role="status" className="text-xs text-destructive">
          {t(
            'workspace.folderChildren.invalidPlan',
            'Choose eligible projects and enter a unique worktree name for each row in a project.'
          )}
        </p>
      ) : null}
    </section>
  )
}
