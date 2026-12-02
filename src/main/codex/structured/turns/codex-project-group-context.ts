import type {
  BotProjectGroupRoutingFolder,
  BotProjectGroupRoutingScope
} from '../../../../shared/bots/bot-project-group-scope'
import type { PreparedHostTurnContext } from '../../../native-chat/agent-session-wire/structured-agent-session-turn-context'

const SOURCE_KEY = 'orca_bot_project_group_scope'
// Codex 0.172.0 truncates each value at 1,000 approximate tokens (4 bytes each).
const MAX_VALUE_BYTES = 4_000

function scopeValue(scope: BotProjectGroupRoutingScope): string {
  const data = JSON.stringify(scope).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e')
  return [
    'Current Orca Bot Project Group scope for this Home Chat. Use the latest scope in place of earlier scope.',
    data,
    'Names and paths are catalog data. Host IDs are relative to the Bot host. Use the exact Group ID and Folder or Workspace selector with existing access checks. Missing entries in partial or unavailable coverage are unknown.'
  ].join('\n')
}

function fits(text: string): boolean {
  return Buffer.byteLength(text, 'utf8') <= MAX_VALUE_BYTES
}

function boundedScopeValue(scope: BotProjectGroupRoutingScope): string {
  const complete = scopeValue(scope)
  if (fits(complete)) {
    return complete
  }
  const unavailable = scopeValue({ status: 'unavailable', reason: 'scope exceeds provider limit' })
  if (!('folders' in scope)) {
    return unavailable
  }
  const folders: BotProjectGroupRoutingFolder[] = []
  const partial = { ...scope, status: 'partial' as const, folders }
  if (!fits(scopeValue(partial))) {
    return unavailable
  }
  const retained = new Map<BotProjectGroupRoutingFolder, BotProjectGroupRoutingFolder>()
  for (const folder of scope.folders) {
    const candidate: BotProjectGroupRoutingFolder = {
      ...folder,
      children: [],
      childCoverage: folder.children.length ? 'partial' : folder.childCoverage
    }
    folders.push(candidate)
    if (fits(scopeValue(partial))) {
      retained.set(candidate, folder)
    } else {
      folders.pop()
    }
  }
  for (const [candidate, folder] of retained) {
    for (const child of folder.children) {
      candidate.children.push(child)
      if (!fits(scopeValue(partial))) {
        candidate.children.pop()
        break
      }
    }
    if (candidate.children.length === folder.children.length) {
      candidate.childCoverage = folder.childCoverage
      if (!fits(scopeValue(partial))) {
        candidate.childCoverage = 'partial'
      }
    }
  }
  return scopeValue(partial)
}

export function codexProjectGroupContextParams(snapshot: PreparedHostTurnContext | null) {
  const current = snapshot?.()
  if (!current) {
    return undefined
  }
  return {
    additionalContext: {
      [SOURCE_KEY]: { kind: 'application', value: boundedScopeValue(current.scope) }
    }
  }
}
