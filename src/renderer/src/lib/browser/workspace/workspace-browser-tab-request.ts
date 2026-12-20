import type {
  BrowserLinkOpenContext,
  BrowserOpenOutcome
} from '../navigation/browser-link-destination'
import type { SearchEngine } from '../../../../../shared/browser/navigation/browser-url'
import type { BrowserClientHostPlacementPreference } from '../../../../../shared/browser/client-hosting/browser-client-host-placement'
import type { TabSplitTarget } from '@/store/slices/tabs/tabs-slice-contract'
import type { BotGroupBrowserOwner } from './bot-group-browser-owner'

export type WorkspaceBrowserTabIntent =
  | { kind: 'new-tab' }
  | { kind: 'url' }
  | { kind: 'search'; engine: SearchEngine }

export type OpenWorkspaceBrowserTabRequest = {
  workspaceId: string
  botGroupOwner?: BotGroupBrowserOwner
  linkContext?: BrowserLinkOpenContext
  onLinkOutcome?: (outcome: BrowserOpenOutcome) => void
  onMaterialized?: (browserPageId: string) => void
  targetGroupId?: string
  /** Opens the tab in a new split beside this group instead of targetGroupId. */
  split?: TabSplitTarget
  /** Client-local unified tab id of the source; a source-following open omits targetGroupId. */
  afterTabId?: string
  url: string
  intent: WorkspaceBrowserTabIntent
  /** Keep the caller's current terminal/task surface selected while creating the tab. */
  focusOnCreate?: boolean
  /** Keep the caller's current workspace selected while creating the tab. */
  selectWorktree?: boolean
  expectedRuntimeEnvironmentId?: string
  expectedSshConnectionId?: string
  /** Keep an existing desktop provider, only after matching the asserted source owner. */
  allowClientBrowserFallback?: boolean
  /** Let an SSH-owned link open a desktop tab when its host browses from this device. */
  allowSshDeviceBrowser?: boolean
  /** Override placement for links whose pane explicitly requires server ownership. */
  browseFromThisDevice?: boolean
  placementPreference?: BrowserClientHostPlacementPreference
}
