import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const SMART_SKILL_POOL_LIMIT = 50
export const SMART_BOT_SKILL_LIMIT = 12
export const SMART_SKILLS_RESELECT = 'Selected Bot skills need review'
export const SmartSkillReferenceSchema = lazyZodSchema(() =>
  z.strictObject({
    ownerId: z.uuid(),
    skillId: z.string().regex(/^[0-9a-f]{16}$/),
    sourceId: z.string().min(1).max(128),
    sourceKind: z.enum(['home', 'repo', 'bundled', 'plugin'])
  })
)
export type SmartSkillReference = z.infer<typeof SmartSkillReferenceSchema>

export const SmartSkillCatalogEntrySchema = lazyZodSchema(() =>
  z.strictObject({
    ref: SmartSkillReferenceSchema,
    name: z.string().min(1).max(160),
    description: z.string().max(400),
    sourceLabel: z.string().min(1).max(160),
    agents: z.array(z.enum(['codex', 'claude'])).max(2)
  })
)
export type SmartSkillCatalogEntry = z.infer<typeof SmartSkillCatalogEntrySchema>
export const BotSmartSkillCatalogParams = lazyZodSchema(() =>
  z.object({ refresh: z.boolean().optional() })
)
export type SmartSkillCatalog = { ownerId: string; entries: SmartSkillCatalogEntry[] }

export const SmartSkillPoolSchema = lazyZodSchema(() =>
  z.array(SmartSkillCatalogEntrySchema.omit({ agents: true })).max(SMART_SKILL_POOL_LIMIT)
)
export type SmartSkillPoolEntry = z.infer<typeof SmartSkillPoolSchema>[number]

export const PersistedSmartBotSkillSchema = lazyZodSchema(() =>
  SmartSkillCatalogEntrySchema.omit({ agents: true }).extend({
    skillFile: z.string().min(1).max(4096),
    agent: z.enum(['codex', 'claude'])
  })
)
export type PersistedSmartBotSkill = z.infer<typeof PersistedSmartBotSkillSchema>

export function smartSkillKey({
  ownerId,
  sourceKind,
  sourceId,
  skillId
}: SmartSkillReference): string {
  return JSON.stringify([ownerId, sourceKind, sourceId, skillId])
}

export function normalizeSmartSkillPool(value: unknown): SmartSkillPoolEntry[] {
  const parsed = SmartSkillPoolSchema.safeParse(value)
  if (!parsed.success) {
    return []
  }
  return [...new Map(parsed.data.map((entry) => [smartSkillKey(entry.ref), entry])).values()]
}
