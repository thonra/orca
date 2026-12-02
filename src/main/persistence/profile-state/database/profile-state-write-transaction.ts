import type Database from '../../../sqlite/sync-database'
import { storageCapacityErrorCode } from '../../../../shared/errors/storage-capacity-error'
import { PROFILE_STATE_MAX_SCHEMA_VERSION } from './profile-state-database-schema'

export class ProfileStateIndeterminateWriteError extends Error {
  readonly code = 'profile-state-write-indeterminate' as const

  constructor(
    cause: unknown,
    readonly rollbackError: unknown
  ) {
    super('Profile state write failed without a confirmed rollback', { cause })
    this.name = 'ProfileStateIndeterminateWriteError'
  }
}

/** Joining an existing transaction would weaken this write's revision fence. */
export function withProfileStateWriteTransaction<T>(
  db: Database.Database,
  write: () => T,
  requiresReplyOnlyBotSupport = false
): T {
  if (db.isTransaction) {
    throw new Error('Profile state write requires an idle database connection')
  }
  let committing = false
  try {
    // Writable connections admit only supported schemas. Keep the policy and its version atomic.
    db.exec(
      requiresReplyOnlyBotSupport
        ? `BEGIN IMMEDIATE; PRAGMA user_version = ${PROFILE_STATE_MAX_SCHEMA_VERSION}`
        : 'BEGIN IMMEDIATE'
    )
    const result = write()
    committing = true
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (!db.isTransaction) {
      // Auto-rollback leaves COMMIT uncertain except SQLITE_FULL: the default powersafe VFS writes its frame last.
      if (committing && storageCapacityErrorCode(error) !== 'SQLITE_FULL') {
        throw new ProfileStateIndeterminateWriteError(error, undefined)
      }
      throw error
    }
    try {
      db.exec('ROLLBACK')
    } catch (rollbackError) {
      throw new ProfileStateIndeterminateWriteError(error, rollbackError)
    }
    throw error
  }
}
