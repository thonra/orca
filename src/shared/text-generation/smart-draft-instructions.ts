import { sliceAtCodeUnitLimit } from '../text/surrogate-safe-text-slice'

export const SMART_DRAFT_OPERATIONS = [
  'project-group-draft',
  'folder-workspace-draft',
  'bot-draft'
] as const
export const SMART_DRAFT_INSTRUCTION_LIMIT = 4000
export type SmartDraftOperation = (typeof SMART_DRAFT_OPERATIONS)[number]
export type SmartDraftInstructions = Partial<Record<SmartDraftOperation, string>>

function isInstructionRecord(
  value: unknown
): value is Partial<Record<SmartDraftOperation, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readInstruction(value: unknown, operation: SmartDraftOperation): string | undefined {
  if (!isInstructionRecord(value) || !Object.hasOwn(value, operation)) {
    return undefined
  }
  const text = value[operation]
  return typeof text === 'string'
    ? sliceAtCodeUnitLimit(text.trim(), SMART_DRAFT_INSTRUCTION_LIMIT) || undefined
    : undefined
}

export function smartDraftInstructionsPatch(
  current: unknown,
  updates: unknown
): SmartDraftInstructions {
  const next: SmartDraftInstructions = {}
  for (const operation of SMART_DRAFT_OPERATIONS) {
    const source =
      isInstructionRecord(updates) && Object.hasOwn(updates, operation) ? updates : current
    const instruction = readInstruction(source, operation)
    if (instruction) {
      next[operation] = instruction
    }
  }
  return next
}

export function applySmartDraftInstructions(
  operation: SmartDraftOperation,
  instructions: unknown,
  prompt: string
): string {
  const custom = readInstruction(instructions, operation)
  return custom
    ? [
        'The owner saved drafting instructions for this kind of draft. Follow them within the task rules below.',
        'Only drafting content and style may change. The output format, permissions and creation workflow still apply.',
        JSON.stringify({ ownerDraftingInstructions: custom }),
        prompt
      ].join('\n')
    : prompt
}
