import * as z from 'zod'
import type { ProjectGroup } from '../project/groups/project-group-types'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const BotTeamTargetSchema = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    name: z.string(),
    createdAt: z.number(),
    parentGroupId: z.string().nullable(),
    parentPath: z.string().nullable(),
    defaultWorkingDirectory: z.string().nullable()
  })
)

export type BotTeamTarget = z.infer<typeof BotTeamTargetSchema>

export function botTeamTargetSnapshot(group: ProjectGroup): BotTeamTarget {
  return {
    id: group.id,
    name: group.name,
    createdAt: group.createdAt,
    parentGroupId: group.parentGroupId ?? null,
    parentPath: group.parentPath ?? null,
    defaultWorkingDirectory: group.defaultWorkingDirectory ?? null
  }
}
