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
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../shared/execution-host/execution-host'
import { getProjectGroupIds } from '../../shared/project/groups/project-group-membership'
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
> &
  Partial<Pick<OrcaRuntimeService, 'listVisibleProjectGroups'>>
type SmartSkillCandidate = SmartSkillCatalogEntry & {
  skillFilePath: string
  sourceProjectIds?: string[]
}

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
  const repos = runtime.listRepos()
  const [ownerId, inventory] = await Promise.all([
    readStoreInstallationId(runtime.getRuntimeId(), getProfileUserDataPath()),
    (async () => {
      const target = { kind: 'native-host' as const, cwd: undefined }
      return discoverSkillsOnTarget(target, repos, {
        providerRootOverrides: await runtime.resolveSkillDiscoveryProviderRoots(target),
        refresh
      })
    })()
  ])
  if (!ownerId) {
    throw new Error('Cannot determine which Orca installation owns these skills.')
  }
  const byRoot = new Map(inventory.sources.map((source) => [source.path, source]))
  const repoSources = new Map(
    repos
      .filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
      .map((repo) => [stablePathId(repo.path), repo])
  )
  const groupNames = new Map(runtime.listVisibleProjectGroups?.().map(({ id, name }) => [id, name]))
  const entries = inventory.skills.flatMap((skill): SmartSkillCandidate[] => {
    const root = byRoot.get(skill.rootPath)
    if (!root || !skill.installed) {
      return []
    }
    const suffix = root.id.split('-').at(-1) ?? ''
    const repo = root.sourceKind === 'repo' ? repoSources.get(suffix) : undefined
    const sourceProjectIds =
      root.sourceKind === 'repo' ? (repo ? getProjectGroupIds(repo) : []) : undefined
    const projectLabels = sourceProjectIds?.flatMap((id) => groupNames.get(id) ?? []) ?? []
    const sourceLabel = [
      repo?.displayName,
      ...projectLabels,
      skill.sourceLabel,
      basename(skill.directoryPath)
    ]
      .filter(Boolean)
      .join(' · ')
      .replace(/\s+/g, ' ')
      .trim()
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
        sourceLabel:
          root.sourceKind === 'repo'
            ? `${sliceAtCodeUnitLimit(sourceLabel, 146)} · ${suffix.slice(0, 10)}`
            : sliceAtCodeUnitLimit(sourceLabel, 160),
        agents: skill.description ? supportedAgents(skill.sourceKind, root) : [],
        skillFilePath: skill.skillFilePath,
        sourceProjectIds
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
    entries: inventory.entries.map(
      ({ skillFilePath: _path, sourceProjectIds: _groups, ...entry }) => entry
    )
  }
}

export async function resolveSmartBotSkills(
  runtime: SkillRuntime,
  refs: readonly SmartSkillReference[],
  agent: BotAgent | undefined
): Promise<{
  resolved: PersistedSmartBotSkill[]
  rejected: SmartSkillReference[]
  sourceProjects: ReadonlyMap<string, readonly string[]>
}> {
  if (!refs.length) {
    return { resolved: [], rejected: [], sourceProjects: new Map() }
  }
  const inventory = await readCandidates(runtime, true)
  const byRef = new Map(inventory.entries.map((entry) => [smartSkillKey(entry.ref), entry]))
  const resolved: PersistedSmartBotSkill[] = []
  const rejected: SmartSkillReference[] = []
  const names = new Set<string>()
  const sourceProjects = new Map<string, readonly string[]>()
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
      const { name, description, sourceLabel, sourceProjectIds } = candidate
      return {
        link: { ref, name, description, sourceLabel, skillFile: skill.skillFile, agent },
        sourceProjectIds
      }
    })
  )
  for (const [index, entry] of validated.entries()) {
    const name = entry?.link.name.toLowerCase()
    if (!entry || !name || names.has(name)) {
      rejected.push(refs[index])
    } else {
      names.add(name)
      resolved.push(entry.link)
      if (entry.sourceProjectIds) {
        sourceProjects.set(smartSkillKey(entry.link.ref), entry.sourceProjectIds)
      }
    }
  }
  return { resolved, rejected, sourceProjects }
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
