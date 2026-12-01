import { updateDelayDaysToMs } from '../../../shared/updater/update-delay'
import { pinForkMacUpdate } from '../electron-updater-loader'
import { UpdaterInstallExecution } from '../lifecycle/updater-install-execution'
import { ReleaseFeedPreflightError } from '../lifecycle/updater-state'
import {
  forkMacReleasePage,
  getForkMacUpdateManifest,
  listForkMacUpdateReleases
} from './fork-mac-release-feed'
import { compareVersions } from './updater-fallback'
import { applyReleaseDelay, toDelayedUpdate } from './updater-release-delay'
import { releaseSelectionPolicy } from './updater-release-policy'
import {
  holdForDaemonProtocol,
  updateInfoDaemonProtocolError
} from './updater-daemon-protocol-hold'

export abstract class UpdaterForkMacFeed extends UpdaterInstallExecution {
  protected async pinForkReleaseFeed(): Promise<'ready' | 'not-available'> {
    const attemptId = this.activeUpdateCheckAttemptId
    const currentVersion = this.updateVersion
    const team = this.getTeamUpdatePolicy?.()
    const { delayDays } = releaseSelectionPolicy({
      team,
      variant: 'default',
      version: currentVersion,
      includePrerelease: false,
      ignoreDelay: this.ignoreUpdateDelayOnce,
      getUpdateDelayDays: this.getUpdateDelayDays
    })
    this.ignoreUpdateDelayOnce = false
    this.delayedUpdate = null
    this.forkUpdateReleaseUrl = null
    this.lambdaUpdateTag = null
    if (team?.updateChannel === 'rc' || team?.minimumVersion !== undefined) {
      throw new Error('The team update policy requires a release line Lambda does not support.')
    }

    const releases = await listForkMacUpdateReleases()
    if (attemptId === null || !this.isActiveUpdateCheckAttempt(attemptId)) {
      return 'not-available'
    }
    const newer = releases.filter(({ version }) => compareVersions(version, currentVersion) > 0)
    const { eligible, releaseDelay } = applyReleaseDelay(
      newer,
      releases,
      currentVersion,
      updateDelayDaysToMs(delayDays),
      Date.now()
    )
    this.delayedUpdate = toDelayedUpdate(delayDays > 0 ? releaseDelay.heldRelease : null, delayDays)
    const target = (delayDays > 0 ? eligible : newer)[0]
    if (!target) {
      return 'not-available'
    }
    const manifest = await getForkMacUpdateManifest(target)
    if (!this.isActiveUpdateCheckAttempt(attemptId)) {
      return 'not-available'
    }
    if (!manifest) {
      throw new ReleaseFeedPreflightError(
        'release-not-ready',
        'default',
        'The Lambda update ZIP or manifest is missing or invalid'
      )
    }
    if (updateInfoDaemonProtocolError(manifest)) {
      return holdForDaemonProtocol(target.tag, currentVersion)
    }
    this.teamUpdateApproval = { policy: team, tags: [target.tag] }
    this.forkUpdateReleaseUrl = forkMacReleasePage(target.tag)
    this.lambdaUpdateTag = target.tag
    pinForkMacUpdate(this.getAutoUpdater(), target.tag, manifest)
    return 'ready'
  }
}
