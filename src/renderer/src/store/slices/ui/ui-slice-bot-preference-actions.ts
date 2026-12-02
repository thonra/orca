import type { UISlice, UISliceGet, UISliceSet } from './ui-slice-contract'
import { normalizeSidebarBotsHeight } from '../../../../../shared/sidebar-bots-height'
import { DEFAULT_BOT_SIDEBAR_VIEW } from '../../../../../shared/bots/bot-sidebar-view'
import { botChatFoldKey, withBotChatFold } from '../../../../../shared/bots/bot-chat-tree'
import {
  DEFAULT_BOT_PROJECT_GROUPS,
  matchesProjectGroup,
  projectGroupRef
} from '../../../../../shared/bots/bot-project-groups'
import { botRefKey } from '@/lib/bot-hosts'

/** The bot sidebar's persisted preferences: its height, view, chat folds and hidden bot workspaces. */
export function createUiBotPreferenceActions(set: UISliceSet, get: UISliceGet): Partial<UISlice> {
  return {
    hideBotCreatedWorkspaces: true,
    setHideBotCreatedWorkspaces: (v) => {
      set({ hideBotCreatedWorkspaces: v })
      window.api.ui.set({ hideBotCreatedWorkspaces: v }).catch(console.error)
    },
    botSidebarView: DEFAULT_BOT_SIDEBAR_VIEW,
    botProjectGroups: DEFAULT_BOT_PROJECT_GROUPS,
    setBotProjectGroupFilter: (filter) =>
      set((s) => {
        const previous = s.botProjectGroups.filter
        return previous === filter ||
          (typeof previous === 'object' &&
            typeof filter === 'object' &&
            matchesProjectGroup(previous, filter))
          ? s
          : { botProjectGroups: { ...s.botProjectGroups, filter } }
      }),
    setBotProjectGroup: (bot, group) => {
      const key = botRefKey(bot)
      if (
        group &&
        !get().projectGroups.some((candidate) =>
          matchesProjectGroup(projectGroupRef(candidate), group)
        )
      ) {
        return
      }
      const assign = window.api?.ui?.setBotProjectGroup
      if (assign) {
        void assign(bot, group).catch(console.error)
        return
      }
      set((s) => {
        if (matchesProjectGroup(s.botProjectGroups.assignments[key], group)) {
          return s
        }
        const assignments = { ...s.botProjectGroups.assignments }
        if (group) {
          assignments[key] = group
        } else {
          delete assignments[key]
        }
        return { botProjectGroups: { ...s.botProjectGroups, assignments } }
      })
    },
    setBotSidebarView: (patch) => {
      const botSidebarView = { ...get().botSidebarView, ...patch }
      set({ botSidebarView })
      window.api.ui.set({ botSidebarView }).catch(console.error)
    },
    botChatFolds: {},
    botChatFold: (hostId, botId, chatId) =>
      get().botChatFolds[botChatFoldKey(hostId, botId, chatId)],
    setBotChatFold: (hostId, botId, chatId, fold) => {
      const key = botChatFoldKey(hostId, botId, chatId)
      const botChatFolds = withBotChatFold(get().botChatFolds, key, fold)
      set({ botChatFolds })
      window.api.ui.set({ botChatFolds }).catch(console.error)
    },
    sidebarBotsHeight: null,
    setSidebarBotsHeight: (height) => {
      const normalized = normalizeSidebarBotsHeight(height)
      window.api.ui.set({ sidebarBotsHeight: normalized }).catch(console.error)
      set({ sidebarBotsHeight: normalized })
    },
    sidebarProjectsFirst: false,
    setSidebarProjectsFirst: (sidebarProjectsFirst) => {
      set({ sidebarProjectsFirst })
      window.api.ui.set({ sidebarProjectsFirst }).catch(console.error)
    }
  }
}
