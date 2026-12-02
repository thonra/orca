import * as z from 'zod'
import { BOT_TOOL_NAME_PATTERN } from '../bot-tools'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_PACKAGE_CONNECTORS } from './bot-connector-kinds'

export const BOT_TEAM_MCP_REQUIREMENT_LIMIT = 32

export const BotTeamConnectionRequirementsSchema = lazyZodSchema(() =>
  z
    .strictObject({
      connectors: z
        .array(z.enum(BOT_PACKAGE_CONNECTORS))
        .max(BOT_PACKAGE_CONNECTORS.length)
        .optional(),
      tools: z
        .array(z.string().regex(BOT_TOOL_NAME_PATTERN))
        .max(BOT_TEAM_MCP_REQUIREMENT_LIMIT)
        .optional(),
      reviewHostTools: z.literal(true).optional(),
      access: z.enum(['owner', 'choose-people']).optional(),
      slackReplies: z.enum(['orca', 'mirror']).optional()
    })
    .refine(
      ({ connectors, tools, slackReplies }) =>
        new Set(connectors).size === (connectors?.length ?? 0) &&
        new Set(tools?.map((name) => name.toLowerCase())).size === (tools?.length ?? 0) &&
        (!slackReplies || connectors?.includes('slack')),
      'Choose distinct connections and tools, and include Slack for reply settings.'
    )
)

export type BotTeamConnectionRequirements = z.infer<typeof BotTeamConnectionRequirementsSchema>
