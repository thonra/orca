import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const WORKTREE_CREATE_FOLDER_COMMAND_SPEC: CommandSpec = {
  path: ['worktree', 'create-folder'],
  summary: 'Create a Folder Workspace in a Group',
  rootHelp: { section: 'Worktrees' },
  usage:
    'orca worktree create-folder --group <id-or-name> --name <name> [--path <folder>] [--item <n> | --task-reference <full-url>] [--json]',
  allowedFlags: [...GLOBAL_FLAGS, 'group', 'name', 'path', 'item', 'task-reference'],
  notes: [
    '--group accepts an exact Group ID or a unique Group name on the selected Orca.',
    'The workspace uses the Group folder unless --path selects a different existing directory. Relative local paths use the caller’s directory. Remote paths must be absolute on the selected host.',
    'From a bot chat with task routing enabled, --item <n> or --task-reference <full-url> binds the Folder to a task and reuses the same Folder on retry.',
    'The result includes the folder:<id> selector for use with --task-folder, --worktree, or --parent-worktree.'
  ],
  examples: ['orca worktree create-folder --group MyGroup --name Delivery --json']
}
