import type Database from '../../../sqlite/sync-database'
import { hasReplyOnlyBots } from '../database/profile-state-reply-only-bots'
import {
  PROFILE_STATE_DATABASE_SCHEMA_VERSION,
  PROFILE_STATE_REPLY_ONLY_BOT_SCHEMA_VERSION
} from '../database/profile-state-database-schema'

/** Old runtimes discard the policy. Raise this profile's compatibility floor inside the write. */
export function protectReplyOnlyBotProfile(db: Database.Database): void {
  if (db.pragma('user_version', { simple: true }) === PROFILE_STATE_DATABASE_SCHEMA_VERSION) {
    db.pragma(`user_version = ${PROFILE_STATE_REPLY_ONLY_BOT_SCHEMA_VERSION}`)
  }
}

export function protectExistingReplyOnlyBots(db: Database.Database | undefined): void {
  if (
    !db ||
    db.pragma('user_version', { simple: true }) !== PROFILE_STATE_DATABASE_SCHEMA_VERSION
  ) {
    return
  }
  const rows = db
    .prepare(
      "SELECT domain, payload FROM profile_state_documents WHERE domain IN ('bots', 'botsNewerAgents')"
    )
    .all()
  if (
    rows.some(
      ({ domain, payload }) =>
        typeof domain === 'string' &&
        typeof payload === 'string' &&
        hasReplyOnlyBots(domain, JSON.parse(payload))
    )
  ) {
    protectReplyOnlyBotProfile(db)
  }
}
