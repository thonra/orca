import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const tabNamingSourceSchema = lazyZodSchema(() =>
  z.object({
    kind: z.enum(['agent', 'terminal', 'web']),
    context: z.string().trim().min(1).max(1_200)
  })
)
export type TabNamingSource = z.infer<typeof tabNamingSourceSchema>

export const tabNamingRequestSchema = lazyZodSchema(() =>
  z.object({
    sources: z.array(tabNamingSourceSchema).min(1).max(8)
  })
)
export const TAB_NAMING_BATCH_SIZE = 8
export const TAB_NAMING_SUGGEST_RPC = 'worktree.tabNames.suggest'

export type TabNamingResult =
  | { status: 'ready'; names: (string | null)[] }
  | { status: 'unavailable' | 'failed' }
