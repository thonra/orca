import { useEffect, useState } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import type { BotTeamAssetSource } from '../../../../../shared/bots/bot-team-assets'
import type {
  BotTeamGroupSnapshot,
  BotTeamPresetConfig,
  SavedBotTeamPreset
} from '../../../../../shared/bots/bot-team-library'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'

const local = { hostId: LOCAL_EXECUTION_HOST_ID } as const
export type BotTeamSnapshotSource = {
  assets: BotTeamAssetSource
  mcpChoices?: readonly string[]
}

type Snapshot = {
  mode: 'edit'
  config: BotTeamPresetConfig
  snapshotSources: Record<string, BotTeamSnapshotSource>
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
      ? callBotRpc<BotTeamGroupSnapshot>(local, 'bots.teams.presets.snapshotWithSources', {
          groupId: initialGroupId
        }).then(({ config, revision, mcpChoices }) => {
          if (active) {
            const snapshotSources = Object.fromEntries(
              config.members.map((member, memberIndex) => [
                member.id,
                {
                  assets: { groupId: initialGroupId, revision, memberIndex },
                  mcpChoices: mcpChoices?.[member.id]
                }
              ])
            )
            onSnapshot({ mode: 'edit', config, snapshotSources })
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
