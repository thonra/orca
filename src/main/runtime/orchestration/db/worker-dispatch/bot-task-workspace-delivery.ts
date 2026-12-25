import { z } from 'zod'
import {
  TaskWorkspacePlacementSchema,
  type TaskWorkspacePlacement
} from '../../../../../shared/rpc-contract/orchestration/task-workspace-routing-params'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import { OrchestrationError } from '../../orchestration-error'
import type { OrchestrationDb } from '../orchestration-db'

export type BotTaskWorkspaceDelivery = {
  key: string
  urlAlias?: string
  placement: TaskWorkspacePlacement
  selectors?: { worktree?: string }
}

/** Safe display and location facts from a recorded task-routing decision. */
export function listBotTaskWorkspaceOrigins(db: OrchestrationDb, botId: string) {
  // The delivery key starts with the JSON-encoded bot id and a comma. The range uses
  // the existing sparse delivery index and never reads options for unrelated Dispatches.
  const prefix = JSON.stringify([botId]).slice(0, -1)
  const rows = db.db
    .prepare(
      `SELECT dispatch_id, worktree_id, start_options,
         CASE WHEN json_valid(effects) THEN effects END AS effects
       FROM worker_dispatches
       WHERE ${taskWorkspaceDeliveryKeySql} >= ? AND ${taskWorkspaceDeliveryKeySql} < ?`
    )
    .all(`${prefix},`, `${prefix}-`)
  return new Map(
    rows.flatMap(({ dispatch_id, worktree_id, start_options, effects }) => {
      if (
        typeof dispatch_id !== 'string' ||
        typeof worktree_id !== 'string' ||
        typeof start_options !== 'string'
      ) {
        return []
      }
      const parsed = StartOptions.safeParse(JSON.parse(start_options))
      if (!parsed.success) {
        return []
      }
      const { workspace, group } = parsed.data.taskWorkspaceDelivery.placement
      const createdName =
        workspace.kind === 'new-child' && typeof effects === 'string'
          ? createdWorktreeName(effects, worktree_id)
          : undefined
      return [
        [
          dispatch_id,
          {
            worktreeId: worktree_id,
            hostId: group.hostId,
            name:
              workspace.kind === 'new-child' ? (createdName ?? workspace.repoName) : workspace.name
          }
        ] as const
      ]
    })
  )
}

const taskWorkspaceDeliveryKeySql = `CASE WHEN json_valid(start_options)
  THEN json_extract(start_options, '$.taskWorkspaceDelivery.key') END`

export const BOT_TASK_WORKSPACE_DELIVERY_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS idx_worker_task_workspace_delivery
  ON worker_dispatches (${taskWorkspaceDeliveryKeySql})
  WHERE ${taskWorkspaceDeliveryKeySql} IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_worker_task_workspace_claim
  ON worker_dispatches (worktree_id) WHERE ${taskWorkspaceDeliveryKeySql} IS NOT NULL;
`

const StartOptions = lazyZodSchema(() =>
  z.object({
    taskWorkspaceDelivery: z.object({
      placement: TaskWorkspacePlacementSchema,
      selectors: z.object({ worktree: z.string().optional() }).optional()
    })
  })
)

const WorktreeEffect = lazyZodSchema(() =>
  z.object({ kind: z.literal('worktree'), id: z.string(), name: z.string() })
)

function createdWorktreeName(effects: string, worktreeId: string): string | undefined {
  const rows: unknown = JSON.parse(effects)
  if (Array.isArray(rows)) {
    for (const effect of rows) {
      const parsed = WorktreeEffect.safeParse(effect)
      if (parsed.success && parsed.data.id === worktreeId) {
        return parsed.data.name
      }
    }
  }
  return undefined
}

type DeliveryLookup = {
  key: string
  urlKey?: string
  origin?: string
  itemOrigins: readonly string[]
}

function dispatchIdForDelivery(
  db: OrchestrationDb,
  { key, urlKey, origin, itemOrigins }: DeliveryLookup
): unknown {
  if (origin) {
    const exact = db.db
      .prepare(`SELECT dispatch_id FROM worker_dispatches WHERE ${taskWorkspaceDeliveryKeySql} = ?`)
      .get(key)?.dispatch_id
    if (typeof exact === 'string') {
      return exact
    }
  }
  const historical = itemOrigins.length
    ? db.db
        .prepare(`SELECT worker_dispatches.dispatch_id, origin_ref
    FROM worker_dispatches JOIN dispatch_contexts ON dispatch_contexts.id = worker_dispatches.dispatch_id
    WHERE origin_ref IN (SELECT value FROM json_each(?))
      AND json_extract(${taskWorkspaceDeliveryKeySql}, '$[0]') = json_extract(?, '$[0]')
      AND json_extract(${taskWorkspaceDeliveryKeySql}, '$[2]') = json_extract(?, '$[2]')
    GROUP BY origin_ref ORDER BY MIN(worker_dispatches.rowid) LIMIT 2`)
        .all(JSON.stringify(itemOrigins), key, key)
    : []
  if (origin && historical.length) {
    return historical[0]?.dispatch_id
  }
  const byUrl = urlKey
    ? db.db
        .prepare(`SELECT worker_dispatches.dispatch_id, origin_ref
    FROM worker_dispatches JOIN dispatch_contexts ON dispatch_contexts.id = worker_dispatches.dispatch_id
    WHERE json_valid(start_options) AND (
      ${taskWorkspaceDeliveryKeySql} = ? OR json_extract(start_options, '$.taskWorkspaceDelivery.urlAlias') = ?
    ) AND (? IS NULL OR origin_ref IS NULL OR origin_ref = ?)
    GROUP BY COALESCE(origin_ref, worker_dispatches.dispatch_id)
    ORDER BY MIN(worker_dispatches.rowid) LIMIT 2`)
        .all(urlKey, urlKey, origin ?? null, origin ?? null)
    : []
  const candidates = new Map(
    [...byUrl, ...historical].map((row) => [row.origin_ref ?? row.dispatch_id, row.dispatch_id])
  )
  if (candidates.size > 1) {
    throw new OrchestrationError(
      'invalid_argument',
      'Multiple Items use this task delivery. Select one with --item.',
      { effectsApplied: false }
    )
  }
  return candidates.values().next().value
}

export function findBotTaskWorkspaceDelivery(db: OrchestrationDb, lookup: DeliveryLookup) {
  const id = dispatchIdForDelivery(db, lookup)
  const row = typeof id === 'string' ? db.getWorkerDispatch(id) : undefined
  if (!row) {
    return undefined
  }
  const options: unknown = JSON.parse(row.start_options)
  const { placement, selectors } = StartOptions.parse(options).taskWorkspaceDelivery
  const { workspace } = placement
  const createdChild = workspace.kind === 'new-child'
  // The recorded effect survives an archive or removal of the checkout.
  if (createdChild && row.worktree_id) {
    return {
      row,
      selectors,
      createdChild,
      placement: {
        ...placement,
        workspace: {
          kind: 'worktree' as const,
          selector: `id:${row.worktree_id}`,
          name: createdWorktreeName(row.effects, row.worktree_id) ?? workspace.repoName,
          repoId: workspace.repoId
        }
      }
    }
  }
  return { row, placement, selectors, createdChild }
}

export function listBotTaskWorktreeClaims(db: OrchestrationDb, worktreeId: string, hostId: string) {
  return db.db
    .prepare(`SELECT DISTINCT
    origin_ref,
    json_extract(${taskWorkspaceDeliveryKeySql}, '$[0]') AS bot_id,
    COALESCE(json_extract(json_extract(start_options, '$.taskWorkspaceDelivery.urlAlias'), '$[1]'),
      json_extract(${taskWorkspaceDeliveryKeySql}, '$[1]')) AS task_identity
    FROM worker_dispatches
    JOIN dispatch_contexts ON dispatch_contexts.id = worker_dispatches.dispatch_id
    WHERE worktree_id = ? AND ${taskWorkspaceDeliveryKeySql} IS NOT NULL
      AND json_extract(start_options, '$.taskWorkspaceDelivery.placement.group.hostId') = ?`)
    .all(worktreeId, hostId)
}
