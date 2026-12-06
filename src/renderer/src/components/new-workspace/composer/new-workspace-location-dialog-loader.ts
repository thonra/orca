import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import type * as SetProjectLocationDialogModule from '@/components/new-workspace/project-location/SetProjectLocationDialog'

// Lazy-load the project-location browser outside boot; warming shares this module entry with the click.
export const loadSetProjectLocationDialog = (): Promise<typeof SetProjectLocationDialogModule> =>
  import('@/components/new-workspace/project-location/SetProjectLocationDialog')

export const SetProjectLocationDialog = lazyWithRetry(
  () =>
    loadSetProjectLocationDialog().then((module) => ({
      default: module.SetProjectLocationDialog
    })),
  { reloadKey: 'set-project-location-dialog' }
)
