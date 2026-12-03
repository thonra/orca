import type { SmartSkillPoolEntry } from '../bots/bot-smart-skills'
import type { SmartDraftInstructions } from './smart-draft-instructions'
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { parseExecutionHostId } from '../execution-host/execution-host'
import type { CommitMessageModel } from '../source-control/ai/generation/commit-message-agent-spec'

export const DRAFT_SOURCE_LIMIT = 12_000
export const DRAFT_AGENTS = ['codex', 'claude'] as const
export const DRAFT_CONVERSATION_WINDOW = 8
export type DraftAgent = (typeof DRAFT_AGENTS)[number]
export type DraftModelListing = {
  models: CommitMessageModel[]
  confirmed: boolean
}
export type SmartDraftGlobalSettings = {
  smartDraftAgent?: DraftAgent
  smartDraftInstructions?: SmartDraftInstructions
  smartSkillPool?: SmartSkillPoolEntry[]
}

export function normalizeDraftAgent(value: unknown): DraftAgent | undefined {
  return DRAFT_AGENTS.find((agent) => agent === value)
}

const draftGenerationMessageSchema = lazyZodSchema(() =>
  z.object({
    role: z.enum(['user', 'assistant']),
    text: z.string().min(1).max(DRAFT_SOURCE_LIMIT)
  })
)

const draftWorkspaceSchema = lazyZodSchema(() =>
  z.strictObject({
    kind: z.enum(['folder', 'worktree']),
    instanceId: z.uuid(),
    permission: z.literal('ask')
  })
)

export type DraftWorkspace = z.infer<typeof draftWorkspaceSchema>

const draftProjectGroupSchema = lazyZodSchema(() =>
  z.strictObject({
    groupId: z.string().min(1).max(256),
    executionHostId: z
      .string()
      .max(256)
      .transform((value, ctx) => {
        const host = parseExecutionHostId(value)
        if (host?.id === value) {
          return host.id
        }
        ctx.addIssue({ code: 'custom', message: 'Invalid execution host' })
        return z.NEVER
      })
  })
)

export type DraftProjectGroup = z.infer<typeof draftProjectGroupSchema>

export function draftWorkspaceSelector(workspace: DraftWorkspace): string {
  return workspace.kind === 'folder'
    ? `id:folder:${workspace.instanceId}`
    : `identity:wt2:local:${workspace.instanceId}`
}

export type DraftNativeSession = {
  requestId: string
  sessionId: string
  permission: DraftWorkspace['permission']
}

export const draftGenerationSelectionSchema = lazyZodSchema(() =>
  z.object({
    agent: z.enum(DRAFT_AGENTS),
    model: z.string().trim().min(1).max(128).optional(),
    effort: z
      .string()
      .regex(/^[a-z][a-z0-9_-]{0,31}$/)
      .optional(),
    workspace: draftWorkspaceSchema.optional(),
    projectGroup: draftProjectGroupSchema.optional()
  })
)

export type DraftGenerationSelection = z.infer<typeof draftGenerationSelectionSchema>

export const draftGenerationRequestSchema = lazyZodSchema(() =>
  draftGenerationSelectionSchema.extend({
    requestId: z.uuid(),
    source: z.string().max(DRAFT_SOURCE_LIMIT).trim().min(1),
    history: draftGenerationMessageSchema.array().max(DRAFT_CONVERSATION_WINDOW)
  })
)

export type DraftGenerationMessage = z.infer<typeof draftGenerationMessageSchema>
export type DraftGenerationRequest = z.infer<typeof draftGenerationRequestSchema>
export type DraftGenerationFailure = {
  status:
    | 'unavailable'
    | 'workspace-unavailable'
    | 'group-unavailable'
    | 'group-empty'
    | 'group-host-unsupported'
    | 'effort-unavailable'
    | 'model-unavailable'
    | 'timed-out'
    | 'canceled'
    | 'failed'
}

export function draftConversationHistory(messages: readonly DraftGenerationMessage[]) {
  const first = messages[0]
  return first
    ? [
        { role: first.role, text: first.text },
        ...messages
          .slice(Math.max(1, messages.length - DRAFT_CONVERSATION_WINDOW + 1))
          .map(({ role, text }) => ({ role, text: text.slice(0, 1600) }))
      ]
    : []
}
