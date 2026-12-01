import { useLayoutEffect, useState } from 'react'
import { useAppStore } from '@/store'
import { useBotHostHas } from '@/lib/bot-host-status'
import type { BotAgent } from '../../../../shared/bot-types'
import { BOTS_SMART_SKILLS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import {
  SMART_BOT_SKILL_LIMIT,
  smartSkillKey,
  type SmartSkillPoolEntry,
  type SmartSkillReference
} from '../../../../shared/bots/bot-smart-skills'
import {
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { loadSmartSkillCatalog } from './use-smart-skill-catalog'

const EMPTY_POOL: SmartSkillPoolEntry[] = []
export type SmartBotSkillCandidate = SmartSkillPoolEntry & { id: string }
type Selection = {
  scope: string
  items: SmartSkillPoolEntry[]
  checked: ReadonlySet<string>
  refused: ReadonlySet<string>
}
const EMPTY_KEYS: ReadonlySet<string> = new Set()

export function useSmartBotSkills(hostId: ExecutionHostId, agent: BotAgent, edited: () => void) {
  const pool = useAppStore((state) => state.settings?.smartSkillPool ?? EMPTY_POOL)
  const supported = useBotHostHas(hostId, BOTS_SMART_SKILLS_RUNTIME_CAPABILITY)
  const target = parseRoutableExecutionHostId(hostId)
  const pairingRevision = useAppStore((state) => {
    const environment =
      target?.kind === 'runtime'
        ? state.runtimeEnvironments.find(({ id }) => id === target.environmentId)
        : undefined
    return environment?.pairingRevision ?? environment?.createdAt
  })
  const scope = JSON.stringify([hostId, pairingRevision, agent])
  const [selection, setSelection] = useState<Selection>()
  const [unavailable, setUnavailable] = useState<string>()
  const active = selection?.scope === scope ? selection : undefined
  const checked = active?.checked ?? EMPTY_KEYS
  const refused = active?.refused ?? EMPTY_KEYS
  const allowed = new Map(pool.map((entry) => [smartSkillKey(entry.ref), entry]))
  const items = selection?.items ?? []
  const eligible = (entry: SmartSkillPoolEntry) =>
    Boolean(
      supported &&
      active &&
      allowed.has(smartSkillKey(entry.ref)) &&
      !refused.has(entry.ref.skillId)
    )

  useLayoutEffect(() => edited(), [edited, scope, supported, pool])

  async function prepare(): Promise<SmartBotSkillCandidate[]> {
    if (!supported || !pool.length || (agent !== 'codex' && agent !== 'claude')) {
      return []
    }
    const result = await loadSmartSkillCatalog(hostId, true).catch(() => null)
    if (!result) {
      setUnavailable(scope)
      return []
    }
    setUnavailable(undefined)
    return result.entries
      .filter((entry) => entry.agents.includes(agent) && allowed.has(smartSkillKey(entry.ref)))
      .map(({ ref, name, description, sourceLabel }, index) => ({
        id: `skill-${index + 1}`,
        ref,
        name,
        description,
        sourceLabel
      }))
  }

  function apply(ids: string[], candidates: SmartBotSkillCandidate[]) {
    const known = new Map(candidates.map(({ id, ...entry }) => [id, entry]))
    const entries = ids.flatMap((id) => {
      const entry = known.get(id)
      return entry ? [entry] : []
    })
    setSelection((previous) => {
      const stillEligible = new Map(
        candidates.map(({ id: _id, ...entry }) => [smartSkillKey(entry.ref), entry])
      )
      const previousChoices =
        previous?.scope === scope
          ? previous.items.filter(({ ref }) => previous.checked.has(smartSkillKey(ref)))
          : []
      const kept = previousChoices.flatMap(({ ref }) => {
        const entry = stillEligible.get(smartSkillKey(ref))
        return entry ? [entry] : []
      })
      const missing = previousChoices.filter(({ ref }) => !stillEligible.has(smartSkillKey(ref)))
      return {
        scope,
        items: [
          ...new Map(
            [...entries, ...kept, ...missing].map((entry) => [smartSkillKey(entry.ref), entry])
          ).values()
        ],
        checked: new Set(kept.map(({ ref }) => smartSkillKey(ref))),
        refused: new Set(missing.map(({ ref }) => ref.skillId))
      }
    })
  }

  function change(entry: SmartSkillPoolEntry, next: boolean): void {
    if (!active || (next && !eligible(entry))) {
      return
    }
    edited()
    const checked = new Set(active.checked)
    const key = smartSkillKey(entry.ref)
    if (next) {
      checked.add(key)
    } else {
      checked.delete(key)
    }
    setSelection({ ...active, checked })
  }

  function refuse(ids: readonly string[]): void {
    setSelection((previous) =>
      previous?.scope === scope
        ? {
            ...previous,
            refused: new Set(ids),
            checked: new Set(
              previous.items
                .filter(
                  ({ ref }) =>
                    !ids.includes(ref.skillId) && previous.checked.has(smartSkillKey(ref))
                )
                .map(({ ref }) => smartSkillKey(ref))
            )
          }
        : previous
    )
  }

  const picked = items.filter((entry) => checked.has(smartSkillKey(entry.ref)) && eligible(entry))
  const pickedNames = new Set(picked.map(({ name }) => name.toLowerCase()))
  return {
    prepare,
    apply,
    refuse,
    reset: () => {
      setSelection(undefined)
      setUnavailable(undefined)
    },
    refs: picked.map(({ ref }): SmartSkillReference => ref),
    review: {
      unavailable: pool.length > 0 && (!supported || unavailable === scope),
      items: items.map((entry) => ({
        entry,
        checked: eligible(entry) && checked.has(smartSkillKey(entry.ref)),
        available: eligible(entry),
        duplicate:
          !checked.has(smartSkillKey(entry.ref)) && pickedNames.has(entry.name.toLowerCase()),
        limit: picked.length >= SMART_BOT_SKILL_LIMIT
      })),
      change
    }
  }
}
