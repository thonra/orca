import { profileStateDatabaseFiles } from '../database/profile-state-storage-classification'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { parseProfileStateRoot } from '../documents/profile-state-document-validation'
import { profileStateHasReplyOnlyBots } from '../database/profile-state-reply-only-bots'
import { ProfileStateRecoveryCommandError } from '../../../../shared/orca-profiles/profile-state-recovery-command'
import { durableWriteTempPath, writeFileDurableSync } from '../../../filesystem/durable-file-write'
import { bestEffortFsyncDirectorySync } from '../../../../shared/secure-storage/secure-file'
import {
  quarantineProfileStateDatabase,
  type ProfileStateDatabaseQuarantine
} from '../recovery/profile-state-database-quarantine'
import { profileStateJsonExportPaths } from './profile-state-export-path'
import { profileStateDatabaseBackupFiles } from '../backup/profile-state-backup-path'
import {
  hasProfileStateAuthorityMarker,
  profileStateAuthorityMarkerPath
} from '../database/profile-state-authority-marker'
import {
  assertProfileStateMaintenance,
  type ProfileStateMaintenance
} from '../access/profile-state-access'

export type ProfileStateJsonRecoveryOptions = {
  maintenance: ProfileStateMaintenance
  databasePath: string
  dataFile: string
  exportPath: string
  profileId: string
  quarantineRoot?: string
  reason?: string
  beforeRestore?: () => void
}

export type ProfileStateJsonRecovery = {
  quarantine: ProfileStateDatabaseQuarantine
  removedDatabaseFiles: readonly string[]
}

/** Preserve failed SQLite authority before restoring the explicitly selected JSON export. */
export function restoreProfileStateJsonExport(
  options: ProfileStateJsonRecoveryOptions
): ProfileStateJsonRecovery {
  assertProfileStateMaintenance(options.maintenance, options)
  const rawJson = readRecoveryExport(options.exportPath)
  const retainedExports = profileStateJsonExportPaths(options.dataFile)
  const retainedBackups = profileStateDatabaseBackupFiles(options.databasePath)
  const recoveryFiles = [options.exportPath, ...retainedExports, ...retainedBackups]
  const authorityMarker = profileStateAuthorityMarkerPath(options.databasePath)
  const hasAuthorityMarker = hasProfileStateAuthorityMarker(options.databasePath)
  if (hasAuthorityMarker) {
    recoveryFiles.push(authorityMarker)
  }
  if (existsSync(options.dataFile)) {
    recoveryFiles.push(options.dataFile)
  }
  const quarantine = quarantineProfileStateDatabase(
    options.databasePath,
    options.profileId,
    options.quarantineRoot,
    options.reason ?? 'profile-state-json-rollback',
    recoveryFiles
  )

  // Invalidate caches before removing database/export evidence.
  options.beforeRestore?.()
  mkdirSync(dirname(options.dataFile), { recursive: true })
  writeFileDurableSync(durableWriteTempPath(options.dataFile), options.dataFile, rawJson)

  const removedDatabaseFiles = profileStateDatabaseFiles(options.databasePath).filter((path) =>
    existsSync(path)
  )
  for (const path of removedDatabaseFiles) {
    rmSync(path)
  }
  // Reserved exports must go or startup would reject restored JSON as a stale mirror.
  const retainedArtifacts = [...retainedBackups, ...retainedExports]
  for (const path of retainedArtifacts) {
    if (path !== options.exportPath) {
      rmSync(path)
    }
  }
  if (hasAuthorityMarker) {
    rmSync(authorityMarker)
  }
  // Keep the selected revision retryable until no reserved artifact can block JSON startup.
  if (retainedArtifacts.includes(options.exportPath)) {
    rmSync(options.exportPath)
  }
  bestEffortFsyncDirectorySync(dirname(options.databasePath))
  return { quarantine, removedDatabaseFiles }
}

function readRecoveryExport(exportPath: string): string {
  if (exportPath.length === 0 || exportPath.includes('\0')) {
    throw new Error('Profile state recovery export path is invalid')
  }
  const rawJson = readFileSync(exportPath, 'utf8')
  if (profileStateHasReplyOnlyBots(parseProfileStateRoot(rawJson))) {
    throw new ProfileStateRecoveryCommandError(
      'invalid_argument',
      'This export contains reply-only bots. To preserve their tool restrictions, restore a protected SQLite backup instead.'
    )
  }
  return rawJson
}
