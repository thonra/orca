import { makeBotsHome, botsHomeCreateInput } from './bot-home-allocation'
export { makeBotsHome, type BotsHomeCreateInput } from './bot-home-allocation'
import type { Bot } from '../../shared/bot-types'
import { botFolderName } from '../../shared/bots/bot-folder-name'
import type { BotStore } from './bot-controller-store'
import {
  botHomeFolder,
  isBotsProjectGroup,
  botsRootFolder,
  localBotHomeFilesystem
} from './bot-home'
import { dirname, join, relative, resolve } from 'node:path'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import {
  isPathInsideOrEqual,
  normalizeRuntimePathForComparison
} from '../../shared/file-access/cross-platform-path'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { BotControllerDependencies } from './bot-controller'

/** Resolves `<bots root>/group-<slug>` only when it is a direct child under `botsRoot`. */
export function resolveBotGroupHomeFolder(botsRoot: string, folder: string): string | null {
  if (!folder.startsWith('group-') || /[/\\\0]/.test(folder) || folder === '..') {
    return null
  }
  const root = resolve(botsRoot)
  const target = resolve(root, folder)
  return relative(root, target) === folder &&
    normalizeRuntimePathForComparison(dirname(target)) === normalizeRuntimePathForComparison(root)
    ? target
    : null
}

/** Removes `<bots root>/group-<slug>` on disk after containment, non-bot, and surviving-reference checks. */
export async function removeBotGroupHomeFolder(
  deps: Pick<BotControllerDependencies, 'botsRoot' | 'filesystem' | 'getStore'>,
  folder: string,
  excludeWorkspaceId?: string
): Promise<boolean> {
  const target = resolveBotGroupHomeFolder(deps.botsRoot(), folder)
  const store = target ? (deps.getStore?.() ?? null) : null
  if (
    !target ||
    !store?.getFolderWorkspaces ||
    !store.getRepos ||
    (await deps.filesystem.readText(join(target, 'bot.json'))) !== null
  ) {
    return false
  }
  const isUsed = (p?: string) => (p ? isPathInsideOrEqual(target, p) : false)
  const referenced =
    store
      .getFolderWorkspaces()
      .some((f) => f.id !== excludeWorkspaceId && !f.connectionId && isUsed(f.folderPath)) ||
    store.getRepos().some((r) => !r.connectionId && isUsed(r.path))
  if (referenced) {
    return false
  }
  await deps.filesystem.removeTree(target).catch((error: unknown) => {
    if (errnoCodeOrUnknown(error) !== 'ENOENT') {
      throw error
    }
  })
  return true
}

/** Removes a group's folder workspace and its `<bots root>/group-<slug>` directory without taking the bot queue. */
export async function removeBotGroupHome(
  runtime: {
    deleteFolderWorkspace: (id: string, options?: { allowBotHome?: boolean }) => Promise<unknown>
    requireStore?: () => RuntimeStore
    getStore?: () => RuntimeStore | null
    botHomeDeps?: Pick<BotControllerDependencies, 'botsRoot' | 'filesystem'> & {
      getStore?: () => RuntimeStore | null
    }
  },
  home: { folderWorkspaceId: string; folder?: string }
): Promise<void> {
  await runtime.deleteFolderWorkspace(home.folderWorkspaceId, { allowBotHome: true })
  if (!home.folder) {
    return
  }
  const d = runtime.botHomeDeps
  const getStore =
    d?.getStore ??
    (() => {
      try {
        return runtime.getStore ? runtime.getStore() : (runtime.requireStore?.() ?? null)
      } catch {
        return null
      }
    })
  const deps = {
    botsRoot: d?.botsRoot ?? botsRootFolder,
    filesystem: d?.filesystem ?? localBotHomeFilesystem,
    getStore
  }
  await removeBotGroupHomeFolder(deps, home.folder, home.folderWorkspaceId).catch((err: unknown) =>
    console.warn('[bot-groups] could not remove group home folder', err)
  )
}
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
