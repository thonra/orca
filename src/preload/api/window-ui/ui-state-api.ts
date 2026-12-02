import type {
  BotProjectGroupPreferences,
  BotProjectGroupRef
} from '../../../shared/bots/bot-project-groups'
import type { FeatureInteractionId } from '../../../shared/feature-education/interactions/feature-interaction-catalog'
import type { PersistedUIState } from '../../../shared/orca-profiles/persisted-ui-state-types'

export type UiStateApi = {
  get: () => Promise<PersistedUIState>
  set: (args: Partial<PersistedUIState>) => Promise<void>
  setBotProjectGroup: (
    bot: BotProjectGroupRef,
    group: BotProjectGroupRef | null
  ) => Promise<void | BotProjectGroupPreferences>
  /** Rejects transport failures so the diff writer retries unacknowledged patches. */
  setWithAck?: (args: Partial<PersistedUIState>) => Promise<void>
  recordFeatureInteraction: (id: FeatureInteractionId) => Promise<PersistedUIState>
  onStateChanged: (callback: (ui: PersistedUIState) => void) => () => void
}
