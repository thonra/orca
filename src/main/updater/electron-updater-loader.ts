import type * as ElectronUpdater from 'electron-updater'
import type { ElectronAppAdapter } from 'electron-updater/out/ElectronAppAdapter'
import type { ProviderRuntimeOptions } from 'electron-updater/out/providers/Provider'
import { forkMacUpdateZipUrl } from './releases/fork-mac-release-feed'

export type ElectronAutoUpdater = typeof ElectronUpdater.autoUpdater

export function loadElectronAutoUpdater(forkVersion?: string): ElectronAutoUpdater {
  // Loading validates app.getVersion(); defer until packaged-update guards pass.
  const updater: typeof ElectronUpdater = require('electron-updater')
  if (!forkVersion) {
    return updater.autoUpdater
  }
  const {
    ElectronAppAdapter: AppAdapter
  }: {
    ElectronAppAdapter: typeof ElectronAppAdapter
  } = require('electron-updater/out/ElectronAppAdapter')
  const adapter = new (class extends AppAdapter {
    override get version(): string {
      return forkVersion
    }
  })()
  return new updater.MacUpdater(undefined, adapter)
}

export function pinForkMacUpdate(
  updater: ElectronAutoUpdater,
  tag: string,
  manifest: ElectronUpdater.UpdateInfo
): void {
  const { Provider }: typeof ElectronUpdater = require('electron-updater')
  updater.setFeedURL({
    provider: 'custom',
    updateProvider: class extends Provider<ElectronUpdater.UpdateInfo> {
      constructor(_options: unknown, _updater: unknown, runtimeOptions: ProviderRuntimeOptions) {
        super(runtimeOptions)
      }

      async getLatestVersion(): Promise<ElectronUpdater.UpdateInfo> {
        return manifest
      }

      resolveFiles() {
        return [{ url: forkMacUpdateZipUrl(tag), info: manifest.files[0] }]
      }
    }
  })
}
