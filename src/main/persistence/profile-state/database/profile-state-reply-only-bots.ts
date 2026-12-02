import { PROFILE_STATE_REPLY_ONLY_BOT_SCHEMA_VERSION } from './profile-state-database-schema'
import { ProfileStateRecoveryCommandError } from '../../../../shared/orca-profiles/profile-state-recovery-command'

export function hasReplyOnlyBots(domain: string, value: unknown): boolean {
  return (
    (domain === 'bots' || domain === 'botsNewerAgents') &&
    Array.isArray(value) &&
    value.some((bot) => bot?.presetTeam?.tools === 'reply-only')
  )
}

export function profileStateHasReplyOnlyBots(state: Record<string, unknown>): boolean {
  return (
    hasReplyOnlyBots('bots', state.bots) ||
    hasReplyOnlyBots('botsNewerAgents', state.botsNewerAgents)
  )
}

export function assertReplyOnlyBotSchema(schemaVersion: number, hasProtectedBots: boolean): void {
  if (schemaVersion < PROFILE_STATE_REPLY_ONLY_BOT_SCHEMA_VERSION && hasProtectedBots) {
    throw new ProfileStateRecoveryCommandError(
      'runtime_error',
      'This SQLite state contains reply-only bots without the required version protection. Select a protected SQLite backup or repair the profile.'
    )
  }
}
