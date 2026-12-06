export const DEFAULT_ACCOUNT_COOLDOWN_MS = 5 * 60 * 60 * 1000

export function cutCooldownResetAt(
  cut: { resetsAt?: number; turnEndedAt: number },
  now: number
): number {
  return cut.resetsAt !== undefined
    ? cut.resetsAt
    : Math.min(cut.turnEndedAt, now) + DEFAULT_ACCOUNT_COOLDOWN_MS
}
