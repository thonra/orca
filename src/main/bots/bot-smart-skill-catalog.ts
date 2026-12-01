import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { BotAgent } from '../../shared/bot-types'
import {
  smartSkillKey,
  type PersistedSmartBotSkill,
  type SmartSkillCatalog,
  type SmartSkillCatalogEntry,
  type SmartSkillReference
} from '../../shared/bots/bot-smart-skills'
import type { SkillDiscoverySource } from '../../shared/skills/discovery/skills'
import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { discoverSkillsOnTarget } from '../skills/discovery/skill-discovery-target'
import { stablePathId } from '../skills/discovery/skill-discovery-classification'
import { admittedSkill } from './bot-linkable-skills'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

type SkillRuntime = Pick<
  OrcaRuntimeService,
  'getRuntimeId' | 'listRepos' | 'resolveSkillDiscoveryProviderRoots'
>
type SmartSkillCandidate = SmartSkillCatalogEntry & { skillFilePath: string }

function supportedAgents(kind: SmartSkillReference['sourceKind'], root: SkillDiscoverySource) {
  const agents: ('codex' | 'claude')[] = []
  if ((kind === 'home' || kind === 'repo') && root.exists && !root.skippedReason) {
    if (root.owner === null || root.owner === 'codex') {
      agents.push('codex')
    }
    if (root.owner === null || root.owner === 'claude') {
      agents.push('claude')
    }
  }
  return agents
}

async function readCandidates(
  runtime: SkillRuntime,
  refresh: boolean
): Promise<{ ownerId: string; entries: SmartSkillCandidate[] }> {
  const [ownerId, inventory] = await Promise.all([
    readStoreInstallationId(runtime.getRuntimeId(), getProfileUserDataPath()),
    (async () => {
      const target = { kind: 'native-host' as const, cwd: undefined }
      return discoverSkillsOnTarget(target, runtime.listRepos(), {
        providerRootOverrides: await runtime.resolveSkillDiscoveryProviderRoots(target),
        refresh
      })
    })()
  ])
  if (!ownerId) {
    throw new Error('Cannot determine which Orca installation owns these skills.')
  }
  const byRoot = new Map(inventory.sources.map((source) => [source.path, source]))
  const entries = inventory.skills.flatMap((skill): SmartSkillCandidate[] => {
    const root = byRoot.get(skill.rootPath)
    if (!root || !skill.installed) {
      return []
    }
    return [
      {
        ref: {
          ownerId,
          sourceKind: skill.sourceKind,
          sourceId: root.id,
          skillId: skill.id
        },
        name: sliceAtCodeUnitLimit(skill.name.replace(/\s+/g, ' ').trim(), 160),
        description: sliceAtCodeUnitLimit(skill.description ?? '', 400),
        sourceLabel: sliceAtCodeUnitLimit(
          `${skill.sourceLabel} · ${basename(skill.directoryPath)}`,
          160
        ),
        agents: skill.description ? supportedAgents(skill.sourceKind, root) : [],
        skillFilePath: skill.skillFilePath
      }
    ]
  })
  return { ownerId, entries }
}

export async function smartSkillCatalog(
  runtime: SkillRuntime,
  refresh = false
): Promise<SmartSkillCatalog> {
  const inventory = await readCandidates(runtime, refresh)
  return {
    ownerId: inventory.ownerId,
    entries: inventory.entries.map(({ skillFilePath: _path, ...entry }) => entry)
  }
}

export async function resolveSmartBotSkills(
  runtime: SkillRuntime,
  refs: readonly SmartSkillReference[],
  agent: BotAgent | undefined
): Promise<{ resolved: PersistedSmartBotSkill[]; rejected: SmartSkillReference[] }> {
  if (!refs.length) {
    return { resolved: [], rejected: [] }
  }
  const inventory = await readCandidates(runtime, true)
  const byRef = new Map(inventory.entries.map((entry) => [smartSkillKey(entry.ref), entry]))
  const resolved: PersistedSmartBotSkill[] = []
  const rejected: SmartSkillReference[] = []
  const names = new Set<string>()
  const validated = await Promise.all(
    refs.map(async (ref) => {
      const candidate = byRef.get(smartSkillKey(ref))
      if (
        !candidate ||
        (agent !== 'codex' && agent !== 'claude') ||
        !candidate.agents.includes(agent)
      ) {
        return null
      }
      const skill = await admittedSkill(candidate.skillFilePath)
      if (
        !skill ||
        stablePathId(skill.skillFile) !== ref.skillId ||
        sliceAtCodeUnitLimit(skill.name, 160) !== candidate.name
      ) {
        return null
      }
      const { name, description, sourceLabel } = candidate
      return { ref, name, description, sourceLabel, skillFile: skill.skillFile, agent }
    })
  )
  for (const [index, entry] of validated.entries()) {
    const name = entry?.name.toLowerCase()
    if (!entry || !name || names.has(name)) {
      rejected.push(refs[index])
    } else {
      names.add(name)
      resolved.push(entry)
    }
  }
  return { resolved, rejected }
}

export async function approvedSmartSkillFolder(
  skill: PersistedSmartBotSkill
): Promise<string | null> {
  const file = await lstat(skill.skillFile).catch(() => null)
  if (!file?.isFile()) {
    return null
  }
  const canonical = await realpath(skill.skillFile).catch(() => null)
  return canonical && stablePathId(canonical) === skill.ref.skillId ? dirname(canonical) : null
}
