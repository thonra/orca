import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const BROWSER_TAB_ACTION_TEXT_LIMIT = 2_400
export const BROWSER_TAB_ACTION_HEADING_LIMIT = 240
export const browserTabActionSnapshotParams = lazyZodSchema(() =>
  z.object({
    worktree: z.string().min(1).optional(),
    page: z.string().min(1),
    loadUnloaded: z.boolean().optional(),
    /** A person asked to organize their own tabs and only they see the result. Never set it for a model. */
    review: z.literal(true).optional()
  })
)

export const browserTabActionDocumentSchema = lazyZodSchema(() =>
  z.object({
    committedUrl: z.string(),
    documentRevision: z.string(),
    text: z.string().max(BROWSER_TAB_ACTION_TEXT_LIMIT).nullable(),
    heading: z.string().max(BROWSER_TAB_ACTION_HEADING_LIMIT).optional(),
    // Omitted controls, opaque regions, and secret redactions make completeness unknown.
    textCompleteness: z.enum(['complete', 'truncated', 'unknown']),
    // Only present for a complete body with inspectable navigation buttons as its sole omission.
    navigationFingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .optional(),
    inputState: z.enum(['clear', 'present', 'unknown']),
    partitionId: z.string().nullable()
  })
)

export type BrowserTabActionDocument = z.infer<typeof browserTabActionDocumentSchema>

export const browserTabActionSnapshotResultSchema = lazyZodSchema(() =>
  z.union([browserTabActionDocumentSchema, z.object({ status: z.literal('unloaded') })]).nullable()
)

export type BrowserTabActionSnapshotResult = z.infer<typeof browserTabActionSnapshotResultSchema>
