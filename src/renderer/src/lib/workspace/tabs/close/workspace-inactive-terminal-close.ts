import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { getTerminalTabOwnerWorktreeIds } from '@/store/terminals/ownership/terminal-tab-owner-index'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TabNamingOwner } from '../workspace-tab-naming-candidates'
import {
  collectTabPtyIds,
  RUNNING_CLOSE_PROBE_TIMEOUT_MS
} from '@/components/terminal/tab-lifecycle/running-terminal-close-guard'
import { checkResourcePtysRunningWork } from '@/components/status-bar/resources/pty/resource-pty-running-work'
import { waitForPromiseWithSignal } from '../../../../../../shared/concurrency/abort-signal-reason'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { ptySessionIdentity } from '../../../../../../shared/terminal/pty/lifecycle/pty-listed-session'

function readTerminalPtys(state: AppState, owner: TabNamingOwner, tab: Tab): string[] {
  const terminals = state.tabsByWorktree[owner.worktreeId]?.filter((row) => row.id === tab.entityId)
  const terminal = terminals?.length === 1 ? terminals[0] : undefined
  if (
    !terminal ||
    state.pendingStartupByTabId[tab.entityId] ||
    (terminal.agentLaunchPane && !terminal.agentLaunchPane.outcome) ||
    [...getTerminalTabOwnerWorktreeIds(state.tabsByWorktree, tab.entityId)].length !== 1
  ) {
    return []
  }
  return [
    ...new Set([
      ...collectTabPtyIds(state, tab.entityId),
      ...(terminal.ptyId ? [terminal.ptyId] : [])
    ])
  ].sort()
}

export function sameIds(before: readonly string[], after: readonly string[]): boolean {
  return before.length === after.length && before.every((id, index) => id === after[index])
}

export async function readIdleTerminalIdentities(
  owner: TabNamingOwner,
  tab: Tab,
  signal: AbortSignal
): Promise<string[]> {
  const ptyIds = readTerminalPtys(useAppStore.getState(), owner, tab)
  if (!window.api.pty || owner.executionHostId !== LOCAL_EXECUTION_HOST_ID || ptyIds.length === 0) {
    return []
  }
  const checkSignal = AbortSignal.any([signal, AbortSignal.timeout(RUNNING_CLOSE_PROBE_TIMEOUT_MS)])
  const inventory = await waitForPromiseWithSignal(
    window.api.pty.listSessions({ connectionId: null }),
    checkSignal
  )
  const rows = inventory
    .filter(
      (session) =>
        ptyIds.includes(session.id) &&
        session.worktreeId === owner.worktreeId &&
        session.agentOwnership === 'absent' &&
        session.idleFencedTermination !== false &&
        !session.exiting &&
        session.incarnationId
    )
    .map((session) => ({ session, identity: ptySessionIdentity(session) }))
  if (
    rows.length !== ptyIds.length ||
    new Set(rows.map(({ session }) => session.id)).size !== ptyIds.length
  ) {
    return []
  }
  // Why: a shell builtin can be running with no children. Require the host's
  // decision-time idle verdict for each exact PTY incarnation.
  const observed = await checkResourcePtysRunningWork(rows, checkSignal)
  return !checkSignal.aborted &&
    sameIds(ptyIds, readTerminalPtys(useAppStore.getState(), owner, tab)) &&
    rows.every(({ identity }) => observed.get(identity) === 'idle')
    ? rows.map(({ identity }) => identity).sort()
    : []
}
