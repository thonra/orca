import { BOT_ORCA_CLI } from './bot-orca-cli-command'

const previousTaskWorkspaceRule = (cli: string): string =>
  '\n- Task workspace routing is on. In Home Chat and automations, dispatch work for a task with ' +
  `${cli} orchestration worker-start --task-scope folder|repo --delivery <stable-id> --item <n> ` +
  '(or --task-reference <full-url>). Use folder scope for one worker coordinating several repos and repo scope for single-repo code work. Use the same delivery ID for retries or duplicate events and a distinct ID for independent work. Add --preview to check placement without dispatching. If a delivery already has a worker, inspect that dispatch and use orchestration send for further work. Follow the placement error if a Folder or repo is missing or ambiguous.'

function taskWorkspaceRule(repoGuidance: string, cli: string): string {
  return [
    previousTaskWorkspaceRule(cli),
    `If a task identifies one Group on the repo host and preview finds no Folder, use ${cli} worktree create-folder --group <id> --name <task-name> --item <n> --json. For a URL-only task, use --task-reference <full-url> instead of --item. This uses the Group directory and finds the same Folder if retried.`,
    `For an Item without a URL, find the Git Project with ${cli} repo list. Preview repo scope with --item <n> --repo <selector> --task-folder folder:<id>, using the returned Folder selector. For a URL-only task, preview with --task-reference <full-url> --task-folder folder:<id>.`,
    `When preview returns a new child, dispatch with those same selectors and delivery ID. ${repoGuidance} Ask which target to use when Groups, Folders, or repos are ambiguous.`
  ].join(' ')
}

const TASK_REUSE_GUIDANCE =
  'Repo scope reuses a worktree only when it is linked to the task or an earlier delivery for the task used it, and otherwise creates one. For independent work that needs its own checkout, add --worktree new-child with a distinct delivery ID.'

const PREVIOUS_TASK_REPO_GUIDANCE =
  'A visible Git Project on that host can supply a child even when it belongs to another Group or is ungrouped.'
const TASK_REPO_GUIDANCE =
  'Repo scope can use an eligible registered Git Project on the Folder’s host, including a Project hidden in the sidebar, in another Group, or ungrouped.'

export function withBotTaskWorkspaceRule(
  block: string,
  enabled?: boolean,
  cli = BOT_ORCA_CLI
): string {
  const previousRule = taskWorkspaceRule(TASK_REPO_GUIDANCE, cli)
  const rule = `${previousRule} ${TASK_REUSE_GUIDANCE}`
  const priorRule = [
    rule,
    previousRule,
    taskWorkspaceRule(PREVIOUS_TASK_REPO_GUIDANCE, cli),
    previousTaskWorkspaceRule(cli)
  ].find((prior) => block.endsWith(prior))
  const base = priorRule ? block.slice(0, -priorRule.length) : block
  return enabled ? base + rule : base
}
