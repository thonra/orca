import { useEffect, useState } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import { useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_SMART_SKILLS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import type { SmartSkillCatalog } from '../../../../shared/bots/bot-smart-skills'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

export function useSmartSkillCatalog(hostId: ExecutionHostId, enabled: boolean) {
  const supported = useBotHostHas(hostId, BOTS_SMART_SKILLS_RUNTIME_CAPABILITY)
  const [revision, setRevision] = useState(0)
  const [loaded, setLoaded] = useState<{
    hostId: ExecutionHostId
    revision: number
    value: SmartSkillCatalog | null
  }>()
  useEffect(() => {
    if (!enabled || !supported) {
      return
    }
    let current = true
    const publish = (value: SmartSkillCatalog | null) => {
      if (current) {
        setLoaded({ hostId, revision, value })
      }
    }
    void loadSmartSkillCatalog(hostId, revision > 0).then(publish, () => publish(null))
    return () => {
      current = false
    }
  }, [enabled, hostId, revision, supported])
  const current = loaded?.hostId === hostId && loaded.revision === revision ? loaded : undefined
  return {
    supported,
    catalog: enabled && supported ? current?.value : undefined,
    refresh: () => setRevision((previous) => previous + 1)
  }
}

export function loadSmartSkillCatalog(hostId: ExecutionHostId, refresh = false) {
  return callBotRpc<SmartSkillCatalog>({ hostId }, 'bots.smartSkillCatalog', { refresh })
}
