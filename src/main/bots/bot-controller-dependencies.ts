import type { Bot } from '../../shared/bot-types'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import type { BotHomeFilesystem } from './bot-home'
import type { BotsHomeCreateInput } from './bot-home-workspace'

export type BotControllerDependencies = {
  getStore: () => RuntimeStore | null
  /** A bot record was saved or removed; `catalogChanged` when its home workspace was added, renamed
   *  or removed with it, which the project catalog also announces. */
  notifyBotsWritten: (catalogChanged: boolean) => void
  /** The project-group controller's own create, so path checks match any folder workspace's. */
  createFolderWorkspace: (
    input: BotsHomeCreateInput,
    assertCurrent?: () => void
  ) => Promise<FolderWorkspace>
  /** Ends the work held in the workspace (terminals, agent status) before it is forgotten. */
  deleteFolderWorkspace: (folderWorkspaceId: string) => Promise<unknown>
  /** Removes the automations that run as the bot, as their own delete does. */
  deleteBotAutomations: (botId: string) => Promise<void>
  /** Saved on another agent: its automations that follow it record that agent. */
  botAgentChanged?: (bot: Bot) => void
  /** Takes the bot out of every group room, as removing it from each would. */
  leaveBotGroups?: (botId: string) => Promise<void>
  botsRoot: () => string
  /** App-owned folder for the bots' drawn Slack icons, outside their homes. */
  slackIconsRoot: () => string
  filesystem: BotHomeFilesystem
  /** The Orca account signed in now, recorded on the links a bot gets. */
  accountUserId?: () => string | null
  /** Drops what this host keeps for a bot outside its record (its Look around), once it is deleted;
   *  the delete answers after it, so teammates' devices are ended by then. */
  forgetBot?: (botId: string) => Promise<void>
}
