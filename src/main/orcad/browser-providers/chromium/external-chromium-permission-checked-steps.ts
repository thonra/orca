import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { BrowserError } from '../../../browser/browser-error'
import { isAgentBrowserUseDenied } from '../../../browser/agent-browser-use-permission'
import { hasActiveRpcAgentBrowserUseCheck } from '../../../runtime/rpc/callers/active-call'
import type { ExternalChromiumBrowserSession } from './external-chromium-browser-session'

export function runPermissionCheckedBrowserSteps(
  session: Pick<ExternalChromiumBrowserSession, 'run'>,
  commands: readonly (readonly string[])[],
  bail: boolean
): Promise<AgentBrowserStep[]> | null {
  return hasActiveRpcAgentBrowserUseCheck() ? runSteps(session, commands, bail) : null
}

async function runSteps(
  session: Pick<ExternalChromiumBrowserSession, 'run'>,
  commands: readonly (readonly string[])[],
  bail: boolean
): Promise<AgentBrowserStep[]> {
  const steps: AgentBrowserStep[] = []
  for (const command of commands) {
    try {
      steps.push({ success: true, result: await session.run(command) })
    } catch (error) {
      if (isAgentBrowserUseDenied(error) || !(error instanceof BrowserError)) {
        throw error
      }
      steps.push({ success: false, error: error.message })
      if (bail) {
        break
      }
    }
  }
  return steps
}

const AgentBrowserStep = lazyZodSchema(() =>
  z.object({
    success: z.boolean(),
    code: z.string().nullish(),
    result: z.unknown().optional(),
    error: z.string().nullable().optional()
  })
)
export const AgentBrowserBatch = lazyZodSchema(() =>
  z.object({
    success: z.boolean().optional(),
    data: z.array(AgentBrowserStep).optional(),
    error: z.string().nullable().optional()
  })
)
export type AgentBrowserStep = z.infer<typeof AgentBrowserStep>
