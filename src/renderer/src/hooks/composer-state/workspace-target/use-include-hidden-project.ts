import { useCallback, useEffect, useState } from 'react'
import { readHostSettings } from '@/components/settings/host-scope/host-settings-read'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isRepoHidden } from '../../../../../shared/project/catalog/hidden-projects'
import { isGitRepoKind } from '../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { resolveHostOwnedSetting } from '../../../../../shared/settings/host-owned-settings'

export function useIncludeHiddenProject(
  repos: readonly Repo[],
  includeLocalHiddenProjects: boolean
): (repo: Repo) => boolean {
  const [remote, setRemote] = useState<{ repos: readonly Repo[]; enabled: ReadonlySet<string> }>()

  useEffect(() => {
    const environments = new Set<string>()
    for (const repo of repos) {
      if (isGitRepoKind(repo) && isRepoHidden(repo)) {
        const target = ipcOrRuntimeTargetForHostId(getRepoExecutionHostId(repo))
        if (target?.kind === 'environment') {
          environments.add(target.environmentId)
        }
      }
    }
    if (environments.size === 0) {
      return
    }
    let current = true
    const enabled = new Set<string>()
    for (const environmentId of environments) {
      void readHostSettings(environmentId).result.then(
        ({ settings }) => {
          if (current && resolveHostOwnedSetting(settings, 'includeHiddenProjects')) {
            enabled.add(environmentId)
            setRemote({ repos, enabled: new Set(enabled) })
          }
        },
        () => {}
      )
    }
    return () => {
      current = false
    }
  }, [repos])

  return useCallback(
    (repo: Repo) => {
      const target = ipcOrRuntimeTargetForHostId(getRepoExecutionHostId(repo))
      return (
        isGitRepoKind(repo) &&
        (target?.kind === 'environment'
          ? remote?.repos === repos && remote.enabled.has(target.environmentId)
          : target?.kind === 'local' && includeLocalHiddenProjects)
      )
    },
    [includeLocalHiddenProjects, remote, repos]
  )
}
