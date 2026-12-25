import { wrapPosixHookCommand } from '../agent-hooks/installation/commands/posix-hook-command'
import { wrapWindowsBatchHookCommand } from '../agent-hooks/installation/commands/windows-direct-cmd-hook-command'
import { WINDOWS_CLAUDE_SESSION_START_ARG } from '../agent-hooks/installation/commands/windows-native-hook-executable'
import { getWindowsManagedLifecycleHook } from '../claude/hooks/claude-windows-hook-command'
import type { DroidManagedHookCommand } from './droid-hook-config-files'

export function droidManagedCommand(scriptPath: string): DroidManagedHookCommand {
  // Factory runs hooks through cmd.exe, where unquoted profile spaces split the path.
  return process.platform === 'win32'
    ? (eventName) =>
        eventName === 'SessionStart'
          ? getWindowsManagedLifecycleHook(scriptPath, WINDOWS_CLAUDE_SESSION_START_ARG).command
          : wrapWindowsBatchHookCommand(scriptPath)
    : () => wrapPosixHookCommand(scriptPath)
}
