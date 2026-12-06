import type { Bot } from '../../shared/bot-types'
import { botFolderName } from '../../shared/bots/bot-folder-name'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { BotControllerDependencies } from './bot-controller'
import type { BotStore } from './bot-controller-store'
import { botHomeFolder, isBotsProjectGroup } from './bot-home'

export type HomeStore = Required<Pick<RuntimeStore, 'getProjectGroups' | 'createProjectGroup'>>
export type HomeRecord = { folder: string; folderWorkspaceId: string }
type HomeDeps = Pick<BotControllerDependencies, 'botsRoot' | 'filesystem' | 'createFolderWorkspace'>

export function createBotGroupHome(
  deps: Pick<BotControllerDependencies, 'botsRoot' | 'filesystem' | 'createFolderWorkspace'>,
  store: BotStore,
  name: string,
  agent: Bot['agent'],
  home?: HomeRecord
): Promise<HomeRecord> {
  return home
    ? ensureTeamGroupHome(deps, store, home, name, agent)
    : makeBotsHome(deps, store, `group-${botFolderName(name)}`, name, agent)
}

export async function ensureTeamGroupHome(
  deps: Pick<BotControllerDependencies, 'botsRoot' | 'filesystem' | 'createFolderWorkspace'>,
  store: BotStore,
  home: HomeRecord,
  name: string,
  agent: Bot['agent']
): Promise<HomeRecord> {
  if (!store.flushPendingOrThrowAsync) {
    throw new Error('The folder workspace store cannot confirm that the group home was saved.')
  }
  if (!/^group-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(home.folder)) {
    throw new Error('The saved group home is invalid.')
  }
  const botsRoot = deps.botsRoot()
  const path = botHomeFolder(home, botsRoot)
  const matchesPath = (candidate: string) =>
    normalizeRuntimePathForComparison(candidate) === normalizeRuntimePathForComparison(path)
  const check = () => {
    const workspaces = store.getFolderWorkspaces()
    const [saved, duplicate] = workspaces.filter(({ id }) => id === home.folderWorkspaceId)
    if (
      duplicate ||
      workspaces.some(
        ({ id, folderPath }) => id !== home.folderWorkspaceId && matchesPath(folderPath)
      ) ||
      (saved &&
        (saved.connectionId ||
          !matchesPath(saved.folderPath) ||
          !store
            .getProjectGroups()
            .some(
              (group) => group.id === saved.projectGroupId && isBotsProjectGroup(group, botsRoot)
            )))
    ) {
      throw new Error('The saved group home conflicts with another folder workspace.')
    }
    return saved
  }
  check()
  await deps.filesystem.makeDirectory(path)
  if (!check()) {
    await deps.createFolderWorkspace({
      ...botsHomeCreateInput(store, botsRoot, { name, folderPath: path, agent }),
      workspaceId: home.folderWorkspaceId
    })
  }
  await store.flushPendingOrThrowAsync({ drainToStableGeneration: false })
  if (!check()) {
    throw new Error('The group home disappeared before deployment completed.')
  }
  return home
}

/** How every home in the hidden Bots group is made, a bot's own or one shared with this account: its
 *  surface is its agent's chat, which whoever opens it shows, so making it starts no terminal there. */
export type BotsHomeCreateInput = {
  workspaceId?: string
  projectGroupId: string
  name: string
  folderPath: string
  agentLaunchMode: 'structured'
  /** Absent for a shared agent's home: its owner's computer runs it, on an agent not known here. */
  createdWithAgent?: Bot['agent']
}

export function botsHomeCreateInput(
  store: HomeStore,
  botsRoot: string,
  home: { name: string; folderPath: string; agent?: Bot['agent'] }
): BotsHomeCreateInput {
  return {
    projectGroupId: botsProjectGroupId(store, botsRoot),
    name: home.name,
    folderPath: home.folderPath,
    agentLaunchMode: 'structured',
    ...(home.agent ? { createdWithAgent: home.agent } : {})
  }
}

/** Reserves `<bots root>/<slug>` (else `<slug>-2`...) and makes its folder workspace in the
 *  hidden Bots group: a bot's home, or a group's. `fill` writes into the folder first; a failure
 *  removes the freshly reserved folder, which holds nothing of the user's yet. */
export async function makeBotsHome(
  deps: HomeDeps,
  store: HomeStore,
  slug: string,
  name: string,
  agent: Bot['agent'],
  fill: (path: string, folder: string) => Promise<void> = async () => {},
  options: { assertCurrent?: () => void; fixedFolder?: boolean } = {}
): Promise<HomeRecord> {
  const botsRoot = deps.botsRoot()
  const folder = await reserveFolder(deps, botsRoot, slug, options.fixedFolder ?? false)
  const path = botHomeFolder({ folder }, botsRoot)
  try {
    await fill(path, folder)
    options.assertCurrent?.()
    const workspace = await deps.createFolderWorkspace(
      botsHomeCreateInput(store, botsRoot, { name, folderPath: path, agent }),
      options.assertCurrent
    )
    return { folder, folderWorkspaceId: workspace.id }
  } catch (error) {
    await deps.filesystem.removeTree(path)
    throw error
  }
}

/** The hidden Bots group every bot home lives in, made the first time one is. */
export function botsProjectGroupId(store: HomeStore, botsRoot: string): string {
  const existing = store.getProjectGroups().find((group) => isBotsProjectGroup(group, botsRoot))
  return (
    existing ??
    store.createProjectGroup({
      name: 'Bots',
      parentPath: botsRoot,
      createdFrom: 'manual'
    })
  ).id
}

/** A folder already on disk may be a kept or another profile's bot, so it is never reused. */
async function reserveFolder(
  deps: Pick<BotControllerDependencies, 'filesystem'>,
  botsRoot: string,
  slug: string,
  fixedFolder: boolean
): Promise<string> {
  for (let suffix = 1; ; suffix++) {
    const folder = suffix === 1 ? slug : `${slug}-${suffix}`
    if (await deps.filesystem.reserveDirectory(botHomeFolder({ folder }, botsRoot))) {
      return folder
    }
    if (fixedFolder) {
      throw new Error('The remote offer home already exists.')
    }
  }
}
