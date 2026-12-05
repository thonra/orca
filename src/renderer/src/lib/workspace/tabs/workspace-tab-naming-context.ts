import { useAppStore } from '@/store'
import { inspectRuntimeTerminalProcess } from '@/runtime/hosted-terminals/inspection/runtime-terminal-process-inspection'
import { readStructuredAgentSessionConversationOutline } from '@/runtime/native-chat/journal/structured-agent-session-journal-reads'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { BrowserTabTreeActionSnapshot } from '@/lib/browser/tab-tree/browser-tab-tree-action-snapshot'
import { redactSecretLike } from '../../../../../shared/crash-reporting/crash-report-redaction'
import { sliceAtCodeUnitLimit } from '../../../../../shared/text/surrogate-safe-text-slice'
import type { WorkspaceNamingCandidate } from './workspace-tab-naming-candidates'

function contextFromUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      return null
    }
    const tail = decodeURIComponent(url.pathname.split('/').findLast(Boolean) ?? '')
    return (
      tail
        .replace(/\.[A-Za-z0-9]{1,5}$/, '')
        .replace(/[-_]+/g, ' ')
        .trim() || null
    )
  } catch {
    return null
  }
}

export function tabNamingContext(value: string | null | undefined): string | null {
  if (!value) {
    return null
  }
  const text = redactSecretLike(value.slice(0, 4_800))
    .replace(/https?:\/\/[^\s<>"']+/gi, (url) => contextFromUrl(url) ?? ' ')
    .replace(/\b[A-Za-z0-9_+/=-]{28,}\b/g, ' ')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, 1_200)
  return /\p{L}{2}/u.test(text) ? text : null
}

function meaningfulLabel(label: string | null | undefined): string | null {
  const text = tabNamingContext(label)
  return text &&
    !/^(?:(?:new )?(?:tab|page)|home|index|untitled|loading|about:blank|browser|terminal(?: \d+)?|(?:ba|z|fi|da|k)?sh|shell|powershell|pwsh|cmd|codex|claude|chat|opencode|grok|gemini|copilot|localhost)[. …]*$/i.test(
      text
    )
    ? text
    : null
}

function meaningfulWebLabel(value: string | null | undefined): string | null {
  const text = meaningfulLabel(value)
  return text &&
    !/^(?:sign in(?: to github)?|log in|navigation menu|skip to content|page not found|access denied|loading(?:[.… ]+please wait)?)[. …]*$/i.test(
      text
    )
    ? text
    : null
}

export function webTabNamingContext(
  title: string,
  snapshot: BrowserTabTreeActionSnapshot
): string | null {
  // A title or URL can echo text intentionally omitted from an inspected document.
  const canUseMetadata =
    snapshot.documentRevision === null || snapshot.textCompleteness === 'complete'
  const heading = meaningfulWebLabel(snapshot.heading)
  const pageTitle =
    canUseMetadata &&
    title !== snapshot.committedUrl &&
    !/^(?:https?:\/\/|[^\s]+\.[a-z]{2,}(?:\/|$))/i.test(title)
      ? meaningfulWebLabel(title)
      : null
  const body = meaningfulWebLabel(snapshot.text)
  const context = [
    heading && `Heading: ${heading}`,
    pageTitle && pageTitle !== heading && `Title: ${sliceAtCodeUnitLimit(pageTitle, 240)}`,
    body && body !== heading && body !== pageTitle && `Excerpt: ${body}`
  ]
    .filter(Boolean)
    .join('\n')
  if (context || !canUseMetadata || snapshot.text) {
    return sliceAtCodeUnitLimit(context, 1_200) || null
  }
  const path = meaningfulWebLabel(contextFromUrl(snapshot.committedUrl))
  return path && /\p{L}+\s+\p{L}+/u.test(path) ? path : null
}

export async function workspaceNamingContext(
  candidate: WorkspaceNamingCandidate
): Promise<string | null> {
  const state = useAppStore.getState()
  const { tab, terminal } = candidate
  if (candidate.kind === 'agent') {
    const statuses = [...state.agentStatusByPaneKey.keysForTab(tab.entityId)]
      .map((key) => state.agentStatusByPaneKey.get(key))
      .filter((status) => status && (!status.worktreeId || status.worktreeId === tab.worktreeId))
    const recent = statuses.sort((a, b) => (b?.updatedAt ?? 0) - (a?.updatedAt ?? 0))[0]
    const task = tabNamingContext(recent?.orchestration?.taskTitle)
    const prompt = tabNamingContext(recent?.prompt)
    if (task || prompt) {
      return tabNamingContext([task, prompt].filter(Boolean).join('\n'))
    }
    if (tab.contentType === 'agent-session') {
      const owner = structuredAgentSessionTargetForTab(state, tab)
      const outline = owner
        ? await readStructuredAgentSessionConversationOutline(owner, tab.entityId).catch(() => null)
        : null
      const entries = outline?.humanMessagesOnly ? outline.entries : []
      const prose = entries
        .slice(-2)
        .map((entry) => entry.preview)
        .join('\n')
      if (prose) {
        return tabNamingContext(prose)
      }
    }
    return meaningfulLabel(terminal?.aiVaultTitle?.title ?? candidate.title)
  }
  const quickCommand = meaningfulLabel(terminal?.quickCommandLabel)
  if (quickCommand) {
    return quickCommand
  }
  const ptyId = candidate.activePtyId
  if (ptyId) {
    const process = await inspectRuntimeTerminalProcess(ptyId, { foregroundOnly: true }).catch(
      () => null
    )
    const program = meaningfulLabel(process?.foregroundProcess?.split(/[\\/]/).at(-1))
    if (program) {
      return program
    }
  }
  const shellTitle = (terminal?.title ?? tab.label).trim()
  return /[\\/]|@|^~/.test(shellTitle) ? null : meaningfulLabel(shellTitle)
}
