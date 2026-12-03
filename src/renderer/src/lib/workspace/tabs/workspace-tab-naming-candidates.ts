import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { readStructuredChatTabName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { resolveOpenTabOccupantAgent } from '@/lib/agent-session/tab-identity/open-tab-occupant-agent'
import { readBrowserTabTreePage } from '@/lib/browser/tab-tree/browser-tab-tree-page-actions'
import {
  browserTabTreeActionPageKey,
  discoverBrowserTabTreeActionPages,
  type BrowserTabTreeActionScope
} from '@/lib/browser/tab-tree/browser-tab-tree-action-scope'
import {
  sameBrowserTabTreeOwner,
  type BrowserTabTreePage,
  type BrowserTabTreePinTarget
} from '@/lib/browser/tab-tree/browser-tab-tree-model'
import {
  readActiveBrowserTabTree,
  workspacePinTarget
} from '@/lib/browser/tab-tree/browser-tab-tree-projection'
import {
  findAmbiguousWorktreeIds,
  getPaletteOwnershipWorktreeIds,
  isUnifiedTabOwnedByWorktree
} from '@/lib/workspace/ownership/unified-tab-host-ownership'
import type { BrowserPage } from '../../../../../shared/browser/workspaces/browser-workspace-types'
import type { TabNamingSource } from '../../../../../shared/text-generation/tab-naming-contract'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { TerminalTab } from '../../../../../shared/workspace-layout/terminal-tab-types'
import { resolveUnifiedTabLabel } from '../../../../../shared/workspace-layout/tab-groups/tab-title-resolution'

export type TabNamingKind = TabNamingSource['kind']
export type TabNamingOwner = BrowserTabTreePinTarget & { workspaceName: string }
type NamingTarget = { key: string; title: string; workspaceName: string }
export type BrowserNamingCandidate = NamingTarget & {
  kind: 'web'
  node: BrowserTabTreePage
  page: BrowserPage
}
export type WorkspaceNamingCandidate = NamingTarget & {
  kind: 'agent' | 'terminal'
  tab: Tab
  terminal: TerminalTab | undefined
  activePtyId: string | null
}
export type TabNamingCandidate = BrowserNamingCandidate | WorkspaceNamingCandidate

export function currentTabNamingOwner(state: AppState): TabNamingOwner | undefined {
  const workspace = state.activeWorktreeId
    ? state.getKnownWorktreeById(
        state.activeWorktreeId,
        state.activeWorkspaceExecutionHostId ?? undefined
      )
    : undefined
  return workspace
    ? { ...workspacePinTarget(workspace), workspaceName: workspace.displayName }
    : undefined
}

export function isCurrentTabNamingOwner(owner: BrowserTabTreePinTarget): boolean {
  const current = currentTabNamingOwner(useAppStore.getState())
  return current !== undefined && sameBrowserTabTreeOwner(owner, current)
}

export function discoverWorkspaceNamingCandidates(
  state: AppState,
  owner: TabNamingOwner
): WorkspaceNamingCandidate[] {
  const workspace = state.getKnownWorktreeById(owner.worktreeId, owner.executionHostId)
  if (!workspace || !sameBrowserTabTreeOwner(owner, workspacePinTarget(workspace))) {
    return []
  }
  const ambiguous = findAmbiguousWorktreeIds(getPaletteOwnershipWorktreeIds(state))
  const terminals = new Map(state.tabsByWorktree[workspace.id]?.map((tab) => [tab.id, tab]))
  const seen = new Set<string>()
  const targets: WorkspaceNamingCandidate[] = []
  for (const tab of state.unifiedTabsByWorktree[workspace.id] ?? []) {
    if (
      (tab.contentType !== 'agent-session' && tab.contentType !== 'terminal') ||
      !isUnifiedTabOwnedByWorktree(tab, workspace, ambiguous)
    ) {
      continue
    }
    const key = JSON.stringify([
      tab.contentType,
      owner.executionHostId,
      owner.worktreeId,
      owner.worktreeInstanceId,
      tab.entityId
    ])
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    const chat = tab.contentType === 'agent-session'
    const terminal = chat ? undefined : terminals.get(tab.entityId)
    const layout = state.terminalLayoutsByTabId[tab.entityId]
    const activePtyId =
      (layout?.activeLeafId ? layout.ptyIdsByLeafId?.[layout.activeLeafId] : null) ??
      terminal?.ptyId ??
      null
    const title = chat
      ? readStructuredChatTabName(tab, state)
      : resolveUnifiedTabLabel(tab, state.settings?.tabAutoGenerateTitle === true, terminal?.title)
    const agent =
      chat ||
      !!resolveOpenTabOccupantAgent({
        tabId: tab.entityId,
        title: terminal?.title || tab.label,
        defaultTitle: terminal?.defaultTitle,
        launchAgent: terminal?.launchAgent,
        layout,
        agentStatusByPaneKey: state.agentStatusByPaneKey,
        sleepingAgentSessionsByPaneKey: state.sleepingAgentSessionsByPaneKey,
        paneForegroundAgentByPaneKey: state.paneForegroundAgentByPaneKey
      })
    targets.push({
      kind: agent ? 'agent' : 'terminal',
      key,
      title,
      workspaceName: owner.workspaceName,
      tab,
      terminal,
      activePtyId
    })
  }
  return targets
}

export function readTabNamingCandidates(
  owner: TabNamingOwner,
  kinds: ReadonlySet<TabNamingKind>,
  scope: BrowserTabTreeActionScope
): TabNamingCandidate[] {
  const state = useAppStore.getState()
  if (!isCurrentTabNamingOwner(owner)) {
    return []
  }
  const workspaceTabs =
    kinds.has('agent') || kinds.has('terminal')
      ? discoverWorkspaceNamingCandidates(state, owner).filter((candidate) =>
          kinds.has(candidate.kind)
        )
      : []
  const web = kinds.has('web')
    ? discoverBrowserTabTreeActionPages(readActiveBrowserTabTree(), owner, scope).flatMap(
        (node): BrowserNamingCandidate[] => {
          const page = readBrowserTabTreePage(state, node)
          return page
            ? [
                {
                  kind: 'web',
                  key: browserTabTreeActionPageKey(node),
                  title: node.title,
                  workspaceName: node.workspaceName,
                  node,
                  page
                }
              ]
            : []
        }
      )
    : []
  return [...workspaceTabs, ...web]
}
