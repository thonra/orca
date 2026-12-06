import type { Bot } from '../../../shared/bot-types'
import { activateAndRevealFolderWorkspace } from './workspace/activation/worktree-activation'

/** False when the home is not in the catalog (or not reachable) yet. */
export const openBotHome = (bot: Bot): boolean =>
  activateAndRevealFolderWorkspace(bot.folderWorkspaceId, {
    executionHostId: bot.hostId,
    // Bots are not rows of the workspace list, so there is nothing there to reveal.
    revealInSidebar: false,
    // Its surface is this account's Home chat, which BotHomeChat opens on the page: never a seeded terminal.
    providesInitialSurface: true
  }) !== false
