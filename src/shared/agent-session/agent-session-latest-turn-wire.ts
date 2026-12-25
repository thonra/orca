import type { AgentJournalTurnLifecycle } from './journal/agent-session-journal-types'

/** Newest turn across the whole journal, including off-page long-running turns. null means no turn; older hosts omit it and clients derive from loaded rows. */
export type AgentSessionLatestTurn = {
  /** The record's journal key, which rows of the turn name as their scope. */
  itemId: string
  /** Host clock at the record's creation, as on its own row; a revision does not move it. */
  observedAt: number
  /** The room operation that opened a bot-group member's turn, including a consumed queue card. */
  openerOperationId?: string
  turn: AgentJournalTurnLifecycle
}
