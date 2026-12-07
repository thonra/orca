import { getEditorDisplayLabel } from '@/components/editor/panel/header/editor-labels'
import {
  flushEditorFrames,
  hasPendingEditorBufferChange
} from '@/components/editor/save/flush/editor-pending-flush'
import { isBotChatTab } from '@/components/bots/bot-workspace'
import { load as chatDraftLoad } from '@/components/native-chat/drafts/native-chat-composer-draft-memory'
import { readNativeChatComposerDraft } from '@/components/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { getStructuredAgentSessionPendingSends } from '@/components/native-chat/session/structured/delivery/structured-agent-session-pending-sends'
import { closeTerminalTab } from '@/components/terminal/tab-lifecycle/terminal-tab-actions'
import { admitStructuredAgentSession } from '@/lib/agent-session/structured-agent-session-busy'
import { closeWorkspaceBrowserTab } from '@/lib/browser/workspace/workspace-browser-tab-close'
import { readStructuredChatTabName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { useAppStore } from '@/store'
import { editorBufferSiblingViewIds } from '@/store/slices/editor/buffers/editor-buffer-views'
import { isEditorTabContentType } from '@/store/slices/editor/tabs/editor-tab-content-type'
import type { AppState } from '@/store/types'
import { resolveUnifiedTabLabel } from '../../../../../../shared/workspace-layout/tab-groups/tab-title-resolution'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  findAmbiguousWorktreeIds,
  getPaletteOwnershipWorktreeIds,
  isOpenFileOwnedByWorktree,
  isUnifiedTabOwnedByWorktree
} from '../../ownership/unified-tab-host-ownership'
import { isCurrentTabNamingOwner, type TabNamingOwner } from '../workspace-tab-naming-candidates'
import { ownWorkspaceValues, viewedWorkspaceEntries } from '../../ownership/own-workspace-entries'
import {
  readInactiveBrowserCloseProof,
  sameInactiveBrowserProof,
  type BrowserCloseProof
} from './workspace-inactive-browser-close'

import { readIdleTerminalIdentities, sameIds } from './workspace-inactive-terminal-close'

type CloseProof =
  | { type: 'browser'; page: BrowserCloseProof }
  | { type: 'terminal'; identities: string[] }
  | { type: 'editor' | 'chat' }

export type WorkspaceInactiveTab = {
  tab: Tab
  label: string
  lastUsed: number | null
  proof: CloseProof | null
}

export function readOrganizerTabs(state: AppState, owner: TabNamingOwner): Tab[] {
  const workspace = state.getKnownWorktreeById(owner.worktreeId, owner.executionHostId)
  if (!workspace) {
    return []
  }
  const ambiguous = findAmbiguousWorktreeIds(getPaletteOwnershipWorktreeIds(state))
  const tabs = (state.unifiedTabsByWorktree[owner.worktreeId] ?? []).filter((tab) =>
    isUnifiedTabOwnedByWorktree(tab, workspace, ambiguous)
  )
  return [...new Map(tabs.map((tab) => [tab.id, tab])).values()]
}

function readEditor(state: AppState, owner: TabNamingOwner, tab: Tab) {
  const workspace = state.getKnownWorktreeById(owner.worktreeId, owner.executionHostId)
  return workspace
    ? state.openFiles.find(
        (file) => file.id === tab.entityId && isOpenFileOwnedByWorktree(file, workspace)
      )
    : undefined
}

function titleForTab(state: AppState, owner: TabNamingOwner, tab: Tab): string {
  if (isEditorTabContentType(tab.contentType)) {
    const file = readEditor(state, owner, tab)
    return file ? getEditorDisplayLabel(file) : tab.label
  }
  if (tab.contentType === 'agent-session') {
    return readStructuredChatTabName(tab, state)
  }
  const terminal = state.tabsByWorktree[owner.worktreeId]?.find((item) => item.id === tab.entityId)
  return resolveUnifiedTabLabel(tab, state.settings?.tabAutoGenerateTitle === true, terminal?.title)
}

function readEligibleTab(owner: TabNamingOwner, before: Tab): Tab | undefined {
  const state = useAppStore.getState()
  if (!isCurrentTabNamingOwner(owner)) {
    return undefined
  }
  // Why: close commands operate on tab IDs. A duplicated ID cannot identify a single target.
  const matchesId = (tab: Tab) => tab.id === before.id
  const matches = ownWorkspaceValues(state.unifiedTabsByWorktree).flat().filter(matchesId)
  if (
    viewedWorkspaceEntries(state.unifiedTabsByWorktree).some(([, tabs]) => tabs.some(matchesId))
  ) {
    return undefined
  }
  const tab =
    matches.length === 1
      ? readOrganizerTabs(state, owner).find((candidate) => candidate.id === before.id)
      : undefined
  const groups = state.groupsByWorktree[owner.worktreeId] ?? []
  if (
    !tab ||
    tab.isPinned ||
    !groups.some((group) => group.id === tab.groupId && group.tabOrder.includes(tab.id)) ||
    groups.some((group) => group.activeTabId === tab.id) ||
    tab.entityId !== before.entityId ||
    tab.executionHostId !== before.executionHostId ||
    tab.contentType !== before.contentType ||
    tab.groupId !== before.groupId ||
    tab.createdAt !== before.createdAt ||
    tab.lastFocusedAt !== before.lastFocusedAt
  ) {
    return undefined
  }
  return tab
}

function editorHasDraft(state: AppState, fileId: string): boolean {
  return editorBufferSiblingViewIds(state, fileId).some(
    (id) => state.editorDrafts[id] !== undefined
  )
}

function chatHasDraft(state: AppState, tab: Tab): boolean {
  const draft = readNativeChatComposerDraft(structuredAgentSessionDraftScopeKey(tab.entityId))
  return (
    isBotChatTab(tab, state) ||
    !chatDraftLoad.hydrated ||
    chatDraftLoad.gaveUp ||
    Boolean(draft.text || draft.images.length || Object.keys(draft.pastedTextFiles ?? {}).length) ||
    getStructuredAgentSessionPendingSends(tab.entityId).length > 0
  )
}

async function withCloseProof(
  owner: TabNamingOwner,
  tab: Tab,
  signal: AbortSignal,
  act: (proof: CloseProof) => void
): Promise<void> {
  const state = useAppStore.getState()
  function accept(proof: CloseProof): void {
    if (!signal.aborted && readEligibleTab(owner, tab)) {
      act(proof)
    }
  }
  if (signal.aborted || !readEligibleTab(owner, tab)) {
    return
  }
  if (tab.contentType === 'agent-session') {
    if (!chatHasDraft(state, tab)) {
      await admitStructuredAgentSession(owner.worktreeId, tab, 'organize-inactive', (busy) => {
        if (!busy && !chatHasDraft(useAppStore.getState(), tab)) {
          accept({ type: 'chat' })
        }
      })
    }
  } else if (tab.contentType === 'terminal') {
    const identities = await readIdleTerminalIdentities(owner, tab, signal)
    if (identities.length) {
      accept({ type: 'terminal', identities })
    }
  } else if (tab.contentType === 'browser') {
    const page = await readInactiveBrowserCloseProof(owner, tab, signal)
    if (page) {
      accept({ type: 'browser', page })
    }
  } else if (isEditorTabContentType(tab.contentType)) {
    const file = readEditor(state, owner, tab)
    if (
      file &&
      !file.isDirty &&
      !editorHasDraft(state, file.id) &&
      !hasPendingEditorBufferChange(state, file.id) &&
      (await flushEditorFrames(state, file.id))
    ) {
      const live = useAppStore.getState()
      if (
        readEditor(live, owner, tab)?.isDirty === false &&
        !editorHasDraft(live, file.id) &&
        !hasPendingEditorBufferChange(live, file.id)
      ) {
        accept({ type: 'editor' })
      }
    }
  }
}

export async function previewWorkspaceInactiveTabs(
  owner: TabNamingOwner,
  unusedForMs: number,
  signal: AbortSignal
): Promise<WorkspaceInactiveTab[]> {
  const state = useAppStore.getState()
  const cutoff = Date.now() - unusedForMs
  const rows = readOrganizerTabs(state, owner).map((tab): WorkspaceInactiveTab => ({
    tab,
    label: titleForTab(state, owner, tab),
    lastUsed:
      tab.lastFocusedAt && Number.isFinite(tab.lastFocusedAt) && tab.lastFocusedAt > 0
        ? tab.lastFocusedAt
        : null,
    proof: null
  }))
  const old = rows.filter((row) => row.lastUsed !== null && row.lastUsed <= cutoff)
  for (let index = 0; index < old.length && !signal.aborted; index += 4) {
    await Promise.all(
      old.slice(index, index + 4).map(async (row) => {
        await withCloseProof(owner, row.tab, signal, (proof) => {
          row.proof = proof
        }).catch(() => {})
      })
    )
  }
  return rows.sort(
    (a, b) =>
      Number(Boolean(b.proof)) - Number(Boolean(a.proof)) ||
      (a.lastUsed ?? Infinity) - (b.lastUsed ?? Infinity)
  )
}

export async function closeWorkspaceInactiveTab(
  owner: TabNamingOwner,
  row: WorkspaceInactiveTab,
  signal: AbortSignal
): Promise<boolean> {
  let closed = false
  await withCloseProof(owner, row.tab, signal, (after) => {
    const before = row.proof
    const state = useAppStore.getState()
    if (before?.type !== after.type) {
      return
    }
    if (after.type === 'browser' && before.type === 'browser') {
      if (!sameInactiveBrowserProof(before.page, after.page)) {
        return
      }
      const plan = closeWorkspaceBrowserTab(owner.worktreeId, row.tab.entityId, row.tab.id)
      closed = plan.closesLocally && plan.removesVisibleTab
    } else if (after.type === 'terminal' && before.type === 'terminal') {
      if (sameIds(before.identities, after.identities)) {
        closeTerminalTab(row.tab.entityId, {
          reason: 'user',
          rejectPinned: true,
          beforeClose: () => !signal.aborted && Boolean(readEligibleTab(owner, row.tab)),
          onClosed: () => {
            closed = true
          }
        })
      }
    } else {
      closed = Boolean(state.closeUnifiedTab(row.tab.id))
    }
  })
  return closed
}
