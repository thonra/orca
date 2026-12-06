import type { Translate } from '../../i18n/mobile-i18n'

export function mobileWorkspaceSectionLabels(t: Translate) {
  return {
    pinned: t('worktree.workspaceListSections.pinned', 'Pinned'),
    all: t('worktree.workspaceListSections.all', 'All'),
    done: t('worktree.workspaceListSections.done', 'Done'),
    'in-review': t('worktree.workspaceListSections.inReview', 'In review'),
    'in-progress': t('worktree.workspaceListSections.inProgress', 'In progress'),
    closed: t('worktree.workspaceListSections.closed', 'Closed')
  }
}
