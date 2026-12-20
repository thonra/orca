import type * as ClaudeAgentSdk from '@anthropic-ai/claude-agent-sdk'
import type { CanUseTool, OnUserDialog } from '@anthropic-ai/claude-agent-sdk'
import type { DescendantTreeVerdict } from '../pty/process-retirement/pty-descendant-exit-verification'

/** Root proof comes from our child handle or processless settlement; tree proof is independently verified. */
export type ClaudeChildExitVerdict = {
  root: DescendantTreeVerdict
  tree: DescendantTreeVerdict
  processless?: boolean
  killDelivered?: true
  outcomeLost?: true
}
export type ClaudeStreamJsonConnectionHandlers = {
  onMessage?: (message: Record<string, unknown>) => void
  /** Raw stdout before the SDK reads it, for state that must keep wire order with permission requests. */
  onStdout?: (chunk: Buffer | string) => void
  /** The connection is to an agent kept from before this app, ahead of any of its output; may
   *  return a raw stdout observer for the kept connection. */
  onReattach?: () => ((chunk: string) => void) | void
  /** The SDK handles request IDs, aborts and deduplication; cannot combine with permissionPromptToolName. */
  canUseTool?: CanUseTool
  /** `request_user_dialog` control; the CLI only emits kinds declared in `supportedDialogKinds`. */
  onUserDialog?: OnUserDialog
  /** An MCP server's request for input; without it the SDK declines every one. */
  onElicitation?: ClaudeAgentSdk.OnElicitation
  /** A transport/process fault; a physical root exit arrives marked observed and is followed by onExit. */
  onFault?: (error: Error) => void
  /** Report observed root exit once; expected stays true even after an unproven close attempt. */
  onExit?: (error: Error, exit?: { expected: boolean }) => void
}
