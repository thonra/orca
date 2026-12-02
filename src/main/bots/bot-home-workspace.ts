import { botFolderName, type Bot } from '../../shared/bot-types'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { BotControllerDependencies } from './bot-controller'
import { botHomeFolder, isBotsProjectGroup } from './bot-home'
import type { BotStore } from './bot-controller-store'
import { normalizeRuntimePathForComparison } from '../../shared/file-access/cross-platform-path'

type HomeStore = Required<Pick<RuntimeStore, 'getProjectGroups' | 'createProjectGroup'>>
export type HomeRecord = { folder: string; folderWorkspaceId: string }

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
      workspaceId: home.folderWorkspaceId,
      projectGroupId: botsGroupId(store, botsRoot),
      name,
      folderPath: path,
      createdWithAgent: agent
    })
  }
  await store.flushPendingOrThrowAsync({ drainToStableGeneration: false })
  if (!check()) {
    throw new Error('The group home disappeared before deployment completed.')
  }
  return home
}

/** Reserves `<bots root>/<slug>` (else `<slug>-2`...) and makes its folder workspace in the
 *  hidden Bots group: a bot's home, or a group's. `fill` writes into the folder first; a failure
 *  removes the freshly reserved folder, which holds nothing of the user's yet. */
export async function makeBotsHome(
  deps: Pick<BotControllerDependencies, 'botsRoot' | 'filesystem' | 'createFolderWorkspace'>,
  store: HomeStore,
  slug: string,
  name: string,
  agent: Bot['agent'],
  fill: (path: string, folder: string) => Promise<void> = async () => {},
  assertCurrent?: () => void
): Promise<HomeRecord> {
  const botsRoot = deps.botsRoot()
  const folder = await reserveFolder(deps, botsRoot, slug)
  const path = botHomeFolder({ folder }, botsRoot)
  try {
    await fill(path, folder)
    assertCurrent?.()
    const workspace = await deps.createFolderWorkspace(
      {
        projectGroupId: botsGroupId(store, botsRoot),
        name,
        folderPath: path,
        createdWithAgent: agent
      },
      assertCurrent
    )
    return { folder, folderWorkspaceId: workspace.id }
  } catch (error) {
    await deps.filesystem.removeTree(path)
    throw error
  }
}

function botsGroupId(store: HomeStore, botsRoot: string): string {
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
  slug: string
): Promise<string> {
  for (let suffix = 1; ; suffix++) {
    const folder = suffix === 1 ? slug : `${slug}-${suffix}`
    if (await deps.filesystem.reserveDirectory(botHomeFolder({ folder }, botsRoot))) {
      return folder
    }
  }
}
