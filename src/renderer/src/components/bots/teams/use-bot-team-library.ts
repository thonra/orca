import { useEffect, useState } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import type { BotTeamAssetSource } from '../../../../../shared/bots/bot-team-assets'
import type {
  BotTeamPresetConfig,
  SavedBotTeamPreset
} from '../../../../../shared/bots/bot-team-library'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'

const local = { hostId: LOCAL_EXECUTION_HOST_ID } as const
type Snapshot = {
  mode: 'edit'
  config: BotTeamPresetConfig
  assetSources: Record<string, BotTeamAssetSource>
}

export function useBotTeamLibrary(
  initialGroupId: string | undefined,
  onSnapshot: (snapshot: Snapshot) => void,
  onError: (error: string) => void
) {
  const [library, setLibrary] = useState<SavedBotTeamPreset[] | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  useEffect(() => {
    let active = true
    const request = initialGroupId
      ? callBotRpc<{ config: BotTeamPresetConfig; revision: number }>(
          local,
          'bots.teams.presets.snapshotWithSources',
          {
            groupId: initialGroupId
          }
        ).then(({ config, revision }) => {
          if (active) {
            const assetSources = Object.fromEntries(
              config.members.map((member, memberIndex) => [
                member.id,
                { groupId: initialGroupId, revision, memberIndex }
              ])
            )
            onSnapshot({ mode: 'edit', config, assetSources })
          }
        })
      : callBotRpc<SavedBotTeamPreset[]>(local, 'bots.teams.presets.list').then((rows) => {
          if (active) {
            setLibrary(rows)
          }
        })
    void request.catch((cause: unknown) => {
      if (active) {
        onError(cause instanceof Error ? cause.message : String(cause))
      }
    })
    return () => {
      active = false
    }
  }, [initialGroupId, loadAttempt, onSnapshot, onError])

  return { library, setLibrary, reloadLibrary: () => setLoadAttempt((attempt) => attempt + 1) }
}
