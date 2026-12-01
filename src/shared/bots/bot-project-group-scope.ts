import * as z from 'zod'
import { parseExecutionHostId } from '../execution-host/execution-host'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const BotProjectGroupScopeSchema = lazyZodSchema(() =>
  z.union([
    z.object({
      groupId: z.string().min(1).max(256),
      executionHostId: z
        .string()
        .max(256)
        .refine((id) => {
          const host = parseExecutionHostId(id)
          return host?.id === id && host.kind !== 'runtime'
        })
        .optional()
    }),
    z.literal('outside-catalog'),
    z.null()
  ])
)

/** Coordinates in the bot host's catalog. Paired-client host IDs have no meaning there. */
export type BotProjectGroupScope = z.infer<typeof BotProjectGroupScopeSchema>
