export const TASK_ROUTING_FLAG_HELP: Record<string, string> = {
  worktree:
    '--worktree <target>    current, an existing worktree selector, new-child or new-top-level; with --task-scope repo, a child of the task Folder or new-child',
  'task-scope':
    '--task-scope <folder|repo> Route by task: folder works in the task Folder, repo works in a Git worktree under it',
  delivery:
    '--delivery <id>        Stable ID for one piece of the task; a repeat finds the same worker and workspace (required with --task-scope)',
  'task-reference':
    '--task-reference <url> Full task URL, instead of --item or to pick one of the Item’s links',
  group: '--group <id>           Group that holds the task Folder, when several match',
  'task-folder':
    '--task-folder <folder:id> Folder that holds the task’s work, when several match or none is linked',
  preview:
    '--preview              Show the routed workspace, whether it is reused or new, and why, without starting a worker'
}

export const CREATE_FOLDER_FLAG_HELP: Record<string, string> = {
  group: '--group <id-or-name>   Group to create the Folder Workspace in',
  name: '--name <name>          Name for the new Folder Workspace',
  path: '--path <folder>        Existing directory to use instead of the Group folder',
  item: '--item <n>             Bind the Folder to this bot item, so a retry finds it again',
  'task-reference':
    '--task-reference <url> Bind the Folder to this task URL, so a retry finds it again'
}
