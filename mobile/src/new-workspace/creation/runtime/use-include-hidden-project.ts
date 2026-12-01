import { useEffect, useMemo, useState } from 'react'
import type { ExecutionHostId } from '../../../../../src/shared/execution-host/execution-host'
import { isRepoHidden } from '../../../../../src/shared/project/catalog/hidden-projects'
import { isGitRepoKind } from '../../../../../src/shared/repository/repo-kind'
import { settingsField } from '../../../settings/mobile-settings-projection'
import { optionalSettingsRead } from '../../../settings/mobile-settings-read-operations'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { MobileWorkspaceRepo } from '../forms/new-worktree-modal-types'
import { serverOf } from '../modal/new-workspace-form-host'

export function useIncludeHiddenProject(
  repos: readonly MobileWorkspaceRepo[],
  desktopClient: RpcClient | null,
  serverClients: ReadonlyMap<ExecutionHostId, RpcClient>,
  visible: boolean
): (repo: MobileWorkspaceRepo) => boolean {
  const clientForRepo = useMemo(
    () => (repo: MobileWorkspaceRepo) => {
      const server = serverOf(repo)
      return server ? serverClients.get(server) : desktopClient
    },
    [desktopClient, serverClients]
  )
  const [prefs, setPrefs] = useState<{
    repos: readonly MobileWorkspaceRepo[]
    enabled: ReadonlySet<RpcClient>
  }>()

  useEffect(() => {
    if (!visible) {
      return
    }
    const clients = new Set(repos.filter(isRepoHidden).map(clientForRepo))
    let stale = false
    const enabled = new Set<RpcClient>()
    for (const client of clients) {
      if (!client) {
        continue
      }
      void optionalSettingsRead
        .request(client)
        .then((reply) => {
          const result = optionalSettingsRead.interpret(reply)
          if (
            !stale &&
            result.accepted &&
            settingsField(result.value, 'includeHiddenProjects') === true
          ) {
            enabled.add(client)
            setPrefs({ repos, enabled: new Set(enabled) })
          }
        })
        .catch(() => {})
    }
    return () => {
      stale = true
    }
  }, [clientForRepo, repos, visible])

  return useMemo(
    () => (repo: MobileWorkspaceRepo) => {
      const client = clientForRepo(repo)
      return isGitRepoKind(repo) && !!client && prefs?.repos === repos && prefs.enabled.has(client)
    },
    [clientForRepo, prefs, repos]
  )
}
