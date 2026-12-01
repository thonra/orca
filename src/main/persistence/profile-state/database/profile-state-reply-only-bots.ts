import type Database from '../../../sqlite/sync-database'

export type ProfileStateReplyOnlyGuard = (db: Database.Database) => void

export function hasReplyOnlyBots(domain: string, value: unknown): boolean {
  return (
    (domain === 'bots' || domain === 'botsNewerAgents') &&
    Array.isArray(value) &&
    value.some((bot) => bot?.presetTeam?.tools === 'reply-only')
  )
}
